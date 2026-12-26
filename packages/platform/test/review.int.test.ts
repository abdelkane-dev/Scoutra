/** Non-régression de la revue de sécurité du concept v2 (docs/securite/revue-concept-v2.md). */
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { mockLlmClient } from '@scoutra/ai';
import { indexExclusionHash, normalizeExclusion } from '@scoutra/connectors';
import { targetsNamedPerson } from '@scoutra/core';
import { createKeyring } from '@scoutra/crypto';
import { addSuppression } from '@scoutra/crm';
import { eq, excludeFromIndex, schema, searchPlaces, upsertPlaces, withTenant } from '@scoutra/db';
import { createBoss, type Boss } from '@scoutra/queue';
import {
  bulkResults,
  createBulkJob,
  createMission,
  createToken,
  createWebhook,
  deliverWebhook,
  handleMcpRequest,
  handlePublicRequest,
  indexQuerySchema,
  missionInputSchema,
  optOutToken,
  purgeBulkJobs,
  readOptOutToken,
  revokeToken,
  runBulkBatch,
  type ApiScope,
  type PlatformDeps,
} from '../src';
import { handles, seedOrgAndOwner } from '../../db/test/helpers';

const info = inject('db');
const keyring = createKeyring(1, { 1: randomBytes(32).toString('base64') });
const hashKey = randomBytes(32);

describe('revue : contrôles purs', () => {
  it('M1 : rien ne peut suivre la signature d’un jeton de désinscription', () => {
    const token = optOutToken(hashKey, '7b6f6a0e-9d5a-4a7e-8a44-0d1b7f6f2a11', 'a'.repeat(64));
    expect(readOptOutToken(hashKey, `${token}."><meta http-equiv=refresh>`)).toBeNull();
    expect(readOptOutToken(hashKey, `${token}.x`)).toBeNull();
  });
  it('M2 : un nom après un verbe de recherche est refusé', () => {
    expect(targetsNamedPerson('Trouver Jean Dupont à Dakar')).not.toBeNull();
    expect(targetsNamedPerson('trouve moi le numero de Jean Dupont')).not.toBeNull();
    expect(targetsNamedPerson('Trouver Hotel Palace à Dakar')).toBeNull();
  });
  it('M5 : pays obligatoire et 3 caractères utiles', () => {
    expect(indexQuerySchema.safeParse({ q: 'restaurant' }).success).toBe(false);
    expect(indexQuerySchema.safeParse({ country: 'SN', q: '!!' }).success).toBe(false);
    expect(indexQuerySchema.safeParse({ country: 'SN', q: 'bar' }).success).toBe(true);
  });
  it('M6 : un numéro formaté donne la même empreinte', () => {
    expect(normalizeExclusion(' +221 (33) 800-00-00 ')).toBe('+221338000000');
    expect(indexExclusionHash('00221 33 800 00 00')).toBe(indexExclusionHash('+221338000000'));
  });
});

describe.skipIf(!info.available)('revue : API, MCP, webhooks, index, masse', () => {
  let h: ReturnType<typeof handles>;
  let boss: Boss;
  let O: { orgId: string; userId: string };
  let deps: PlatformDeps;

  const key = (scopes: ApiScope[], rate = 600) =>
    withTenant(h.app.db, O, (tx) =>
      createToken(tx, O, { name: 'r', scopes, expiresInDays: 1, ratePerMinute: rate }),
    );
  const api = async (secret: string, method: string, path: string, body?: unknown) => {
    const res = await handlePublicRequest(
      deps,
      new Request(`https://app.test.invalid/api/public/v1${path}`, {
        method,
        headers: {
          authorization: `Bearer ${secret}`,
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      }),
      path,
      'https://app.test.invalid',
    );
    return res.status;
  };

  beforeAll(async () => {
    h = handles(info);
    boss = createBoss(info.appUrl);
    boss.on('error', () => undefined);
    await boss.start();
    O = await seedOrgAndOwner(h.auth, 'revue', 'SN');
    await h.auth.db
      .update(schema.organizations)
      .set({ trialEligible: true })
      .where(eq(schema.organizations.id, O.orgId));
    deps = { db: h.app.db, boss: async () => boss, mode: 'saas', keyring, hashKey };
  });
  afterAll(async () => {
    await boss.stop({ graceful: false });
    await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  it('H1 : un lot JSON-RPC est refusé ; corps trop long refusé', async () => {
    const { secret } = await key(['index:read']);
    const send = (body: string) =>
      handleMcpRequest(
        deps,
        new Request('https://app.test.invalid/api/mcp', {
          method: 'POST',
          headers: {
            authorization: `Bearer ${secret}`,
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
          },
          body,
        }),
      );
    const call = {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'check_contact_rules', arguments: { country: 'SN' } },
    };
    expect((await send(JSON.stringify(Array.from({ length: 100 }, () => call)))).status).toBe(400);
    expect((await send(`{"a":"${'x'.repeat(300_000)}"}`)).status).toBe(413);
    const one = await (await send(JSON.stringify(call))).text();
    expect(one).toContain('Untrusted data');
  });

  it('H2 : s’abonner exige la lecture ; la révocation coupe les livraisons', async () => {
    const only = await key(['webhooks:manage']);
    const body = { url: 'https://hooks.example.org/x', events: ['prospect.delivered'] };
    expect(await api(only.secret, 'POST', '/webhooks', body)).toBe(403);
    const full = await key(['webhooks:manage', 'prospects:read']);
    expect(await api(full.secret, 'POST', '/webhooks', body)).toBe(201);
    const [hook] = await withTenant(h.app.db, O, (tx) => tx.select().from(schema.webhooks));
    expect(hook).toMatchObject({ tokenId: full.key.id, enabled: true });
    const [delivery] = await withTenant(h.app.db, O, (tx) =>
      tx
        .insert(schema.webhookDeliveries)
        .values({ organizationId: O.orgId, webhookId: hook!.id, event: 'prospect.delivered' })
        .returning(),
    );
    await withTenant(h.app.db, O, (tx) => revokeToken(tx, O, full.key.id));
    let sent = 0;
    const outcome = await deliverWebhook(h.app.db, {
      orgId: O.orgId,
      deliveryId: delivery!.id,
      keyring,
      mode: 'saas',
      send: async () => (sent++, 200),
      now: new Date(Date.now() + 1000),
    });
    expect([outcome, sent]).toEqual(['skipped', 0]);
    const [after] = await withTenant(h.app.db, O, (tx) => tx.select().from(schema.webhooks));
    expect(after).toMatchObject({ enabled: false, disabledReason: 'api_key_revoked' });
    // Sans clé d'origine encore valable, pas de réactivation ni de livraison d'essai.
    const manual = await withTenant(h.app.db, O, (tx) =>
      createWebhook(
        tx,
        { ...O, keyring, mode: 'saas' },
        { url: 'https://hooks.example.org/y', events: ['credits.low'] },
      ),
    );
    expect(manual.webhook.enabled).toBe(true);
  });

  it('M2 : une mission visant une personne nommée est refusée', async () => {
    await expect(
      withTenant(h.app.db, O, (tx) =>
        createMission(
          tx,
          O,
          missionInputSchema.parse({ objective: 'Trouver Jean Dupont', countries: ['SN'] }),
        ),
      ),
    ).rejects.toMatchObject({ code: 'invalid_input' });
  });

  it('M6 : retrait immédiat d’un numéro quel que soit son format', async () => {
    await upsertPlaces(h.migrator.db, [
      {
        id: 'syn-rev-1',
        countryCode: 'TG',
        name: 'Démo',
        nameSearch: 'demo',
        phones: ['+228 (90) 00-00-00'],
        release: 'r',
      },
    ]);
    const v = normalizeExclusion('+228 90 00 00 00');
    await excludeFromIndex(h.migrator.db, [indexExclusionHash(v)], [v]);
    const [p] = await searchPlaces(h.app.db, { country: 'TG' }, { limit: 1 });
    expect(p!.phones).toEqual([]);
  });

  it('M7 : résultats en masse refiltrés après une opposition, puis purgés', async () => {
    const job = await createBulkJob(h.app.db, boss, O, {
      items: [{ domain: 'bulk.example.org', deep: true }],
      deep: true,
    });
    await runBulkBatch(
      {
        db: h.app.db,
        mode: 'license',
        keyring,
        hashKey,
        readSite: async (domain) => ({
          domain,
          reachable: true,
          robotsDisallowed: false,
          https: true,
          emails: ['contact@bulk.example.org'],
          phones: [],
          socialLinks: [],
          signals: [],
          pages: [],
          fetchedPages: 1,
        }),
      },
      O.orgId,
      job.id,
    );
    await withTenant(h.app.db, O, (tx) => tx.update(schema.bulkItems).set({ status: 'done' }));
    const read = () =>
      bulkResults(h.app.db, keyring, O.orgId, job.id, { after: -1, limit: 10, hashKey });
    await withTenant(h.app.db, O, (tx) =>
      addSuppression(
        tx,
        { ...O, hashKey, canManageDomains: true },
        { kind: 'email', value: 'contact@bulk.example.org', reason: 'erasure' },
      ),
    );
    expect(JSON.stringify((await read()).items.map((i) => i.result))).not.toContain('contact@');
    await withTenant(h.app.db, O, (tx) =>
      tx.update(schema.bulkJobs).set({ createdAt: new Date(Date.now() - 40 * 86_400_000) }),
    );
    expect(await purgeBulkJobs(h.app.db, O.orgId)).toBe(1);
  });

  it('M4 : plafond quotidien des cellules IA, réponses vides comprises', async () => {
    const { runTableBatch } = await import('../src');
    const ids = await withTenant(h.app.db, O, async (tx) => {
      const [p] = await tx
        .insert(schema.prospects)
        .values({
          organizationId: O.orgId,
          kind: 'company',
          prospectingModel: 'b2b',
          displayName: 'IA',
          countryCode: 'SN',
          dedupeKey: 'revue-ia',
          deliveredAt: new Date(),
        })
        .returning();
      const [t] = await tx
        .insert(schema.dataTables)
        .values({ organizationId: O.orgId, name: 't', source: {} })
        .returning();
      const [c] = await tx
        .insert(schema.tableColumns)
        .values({
          organizationId: O.orgId,
          tableId: t!.id,
          name: 'Q',
          kind: 'ai',
          config: { prompt: 'réponds null' },
          position: 0,
        })
        .returning();
      const [r] = await tx
        .insert(schema.tableRows)
        .values({ organizationId: O.orgId, tableId: t!.id, prospectId: p!.id, position: 0 })
        .returning();
      await tx
        .insert(schema.tableCells)
        .values({ organizationId: O.orgId, rowId: r!.id, columnId: c!.id });
      // Plafond de la formule d'essai (300) déjà atteint aujourd'hui.
      await tx.insert(schema.usageEvents).values(
        Array.from({ length: 300 }, () => ({
          organizationId: O.orgId,
          kind: 'llm',
          provider: 'x',
          source: 'table_column',
        })),
      );
      return { columnId: c!.id };
    });
    let calls = 0;
    await runTableBatch(
      {
        db: h.app.db,
        mode: 'saas',
        keyring,
        hashKey,
        llm: mockLlmClient(() => (calls++, { answer: null, evidence: null })),
      },
      O.orgId,
      ids.columnId,
    );
    expect(calls).toBe(0);
    const [cell] = await withTenant(h.app.db, O, (tx) => tx.select().from(schema.tableCells));
    expect(cell).toMatchObject({ state: 'error', source: 'daily_cap' });
  });
});
