import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createKeyring, encryptSecret, keyedHash } from '@scoutra/crypto';
import { eq, grantCredits, schema, walletBalanceMc, withTenant } from '@scoutra/db';
import { createBoss, ensureTrialCredits, planFor, type Boss } from '@scoutra/queue';
import { importPlaces } from '../../../apps/worker/src/index-import';
import {
  createToken,
  createWebhook,
  deliverWebhook,
  handleMcpRequest,
  handlePublicRequest,
  openApiDocument,
  runBulkBatch,
  verifyWebhook,
  webhookInputSchema,
  type ApiScope,
  type PlatformDeps,
} from '../src';
import { handles, seedOrgAndOwner } from '../../db/test/helpers';

const info = inject('db');
const keyring = createKeyring(1, { 1: randomBytes(32).toString('base64') });
const hashKey = randomBytes(32);

describe.skipIf(!info.available)('API publique, clés, bulk et webhooks', () => {
  let h: ReturnType<typeof handles>;
  let boss: Boss;
  let deps: PlatformDeps;
  let A: { orgId: string; userId: string };
  let B: { orgId: string; userId: string };
  let keyA: string;
  let keyB: string;
  let prospectA: string;

  const call = async (
    key: string | null,
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) => {
    const res = await handlePublicRequest(
      deps,
      new Request(`https://app.test.invalid/api/public/v1${path}`, {
        method,
        headers: {
          ...(key ? { authorization: `Bearer ${key}` } : {}),
          ...(body ? { 'content-type': 'application/json' } : {}),
          ...headers,
        },
        body: body ? JSON.stringify(body) : undefined,
      }),
      path.split('?')[0]!,
      'https://app.test.invalid',
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- réponses JSON variées en test
    return { status: res.status, headers: res.headers, body: (await res.json()) as any };
  };

  const token = (org: { orgId: string; userId: string }, scopes: ApiScope[], rate = 600) =>
    withTenant(h.app.db, org, (tx) =>
      createToken(tx, org, { name: 'test', scopes, expiresInDays: 30, ratePerMinute: rate }),
    );
  const all: ApiScope[] = [
    'index:read',
    'prospects:read',
    'prospects:write',
    'missions:read',
    'missions:write',
    'lists:write',
    'suppressions:write',
    'webhooks:manage',
    'usage:read',
    'credits:spend',
  ];

  beforeAll(async () => {
    h = handles(info);
    boss = createBoss(info.appUrl);
    boss.on('error', () => undefined);
    await boss.start();
    deps = {
      db: h.app.db,
      boss: async () => boss,
      mode: 'saas',
      keyring,
      hashKey,
      readSite: async () => null,
    };
    A = await seedOrgAndOwner(h.auth, 'api-a', 'SN');
    B = await seedOrgAndOwner(h.auth, 'api-b', 'SN');
    for (const org of [A, B])
      await withTenant(h.app.db, org, (tx) =>
        grantCredits(tx, {
          orgId: org.orgId,
          origin: 'pack',
          amountMc: 10_000,
          expiresAt: new Date(Date.now() + 864e5),
          ref: 'test',
        }),
      );
    keyA = (await token(A, all)).secret;
    keyB = (await token(B, all)).secret;
    prospectA = await withTenant(h.app.db, A, async (tx) => {
      const [p] = await tx
        .insert(schema.prospects)
        .values({
          organizationId: A.orgId,
          kind: 'company',
          prospectingModel: 'b2b',
          displayName: 'Atelier Démo API',
          countryCode: 'SN',
          dedupeKey: 'api-demo',
          status: 'drafted',
          deliveredAt: new Date(),
          channelDecisions: [{ channel: 'email', outcome: 'allow', conditions: {} }],
        })
        .returning({ id: schema.prospects.id });
      const [c] = await tx
        .insert(schema.contacts)
        .values({
          organizationId: A.orgId,
          prospectId: p!.id,
          channel: 'email',
          valueEncrypted: encryptSecret(
            'contact@demo.example.org',
            { orgId: A.orgId, purpose: 'contact:email' },
            keyring,
          ),
          valueHash: keyedHash('contact@demo.example.org', hashKey, 'contact:email'),
        })
        .returning({ id: schema.contacts.id });
      const base = {
        organizationId: A.orgId,
        prospectId: p!.id,
        collectedAt: new Date(),
        legalBasis: 'legitimate_interest' as const,
        countryCode: 'SN',
      };
      await tx.insert(schema.evidence).values([
        { ...base, fieldPath: 'display_name', sourceCode: 'website' },
        { ...base, fieldPath: 'contact.email', sourceCode: 'website', contactId: c!.id },
      ]);
      return p!.id;
    });
    // Échantillon SYNTHÉTIQUE d'index.
    await importPlaces(
      h.migrator.db,
      (async function* () {
        for (let i = 0; i < 5; i++)
          yield JSON.stringify({
            id: `syn-api-${i}`,
            names: { primary: `Pharmacie Démo ${i}` },
            confidence: 0.9,
            taxonomy: { primary: 'pharmacy' },
            addresses: [{ locality: 'Ville', country: 'BJ' }],
            websites: [`https://pharma${i}.example.org`],
            phones: [`+22960000000${i}`],
            sources: [{ dataset: 'synthetic', license: 'CC0-1.0' }],
          });
      })(),
      { country: 'BJ', release: 'r1', origin: 'sample' },
    );
  });
  afterAll(async () => {
    await boss.stop({ graceful: false });
    await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  it('clé absente, fausse ou révoquée : 401 ; portée manquante : 403', async () => {
    expect((await call(null, 'GET', '/usage')).status).toBe(401);
    expect((await call(`sk_live_${'x'.repeat(43)}`, 'GET', '/usage')).status).toBe(401);
    const limited = await token(A, ['index:read']);
    const r = await call(limited.secret, 'GET', '/prospects');
    expect(r.status).toBe(403);
    expect(r.body.error).toMatchObject({ code: 'forbidden', requestId: expect.any(String) });
    await withTenant(h.app.db, A, (tx) =>
      tx
        .update(schema.apiTokens)
        .set({ revokedAt: new Date() })
        .where(eq(schema.apiTokens.id, limited.key.id)),
    );
    expect((await call(limited.secret, 'GET', '/index/count?country=BJ')).status).toBe(401);
  });

  it('isolation : la clé de B ne voit rien de A', async () => {
    const mine = await call(keyA, 'GET', '/prospects');
    expect(mine.body.items.map((i: { id: string }) => i.id)).toContain(prospectA);
    expect(mine.body.items[0].contacts[0].value).toBe('contact@demo.example.org');
    const other = await call(keyB, 'GET', '/prospects');
    expect(other.body.items).toEqual([]);
    expect((await call(keyB, 'GET', `/prospects/${prospectA}`)).status).toBe(404);
    expect(
      (await call(keyB, 'PATCH', `/prospects/${prospectA}`, { qualification: 'qualified' })).status,
    ).toBe(404);
  });

  it('index : débit par fiche rendue, idempotence, curseur, solde insuffisant', async () => {
    const body = { filters: { country: 'BJ' }, limit: 3 };
    const balance = () => withTenant(h.app.db, A, (tx) => walletBalanceMc(tx, A.orgId));
    const before = await balance();
    const first = await call(keyA, 'POST', '/index/search', body, { 'idempotency-key': 'k1' });
    expect(first.status).toBe(200);
    expect(first.body.items).toHaveLength(3);
    expect(await balance()).toBe(before - 300);
    const replay = await call(keyA, 'POST', '/index/search', body, { 'idempotency-key': 'k1' });
    expect(replay.headers.get('idempotent-replayed')).toBe('true');
    expect(replay.body).toEqual(first.body);
    expect(await balance()).toBe(before - 300);
    expect(
      (
        await call(
          keyA,
          'POST',
          '/index/search',
          { ...body, limit: 2 },
          { 'idempotency-key': 'k1' },
        )
      ).status,
    ).toBe(409);
    const next = await call(keyA, 'POST', '/index/search', {
      ...body,
      cursor: first.body.nextCursor,
    });
    expect(next.body.items).toHaveLength(2);
    // Aucun résultat : aucun débit.
    const b = await balance();
    await call(keyA, 'POST', '/index/search', { filters: { country: 'BJ', q: 'introuvable' } });
    expect(await balance()).toBe(b);
    await withTenant(h.app.db, B, (tx) => tx.update(schema.creditBuckets).set({ remainingMc: 0 }));
    expect((await call(keyB, 'POST', '/index/search', body)).status).toBe(402);
  });

  it('limite de débit par clé : 429 avec Retry-After', async () => {
    const slow = await token(A, ['usage:read'], 2);
    await call(slow.secret, 'GET', '/usage');
    await call(slow.secret, 'GET', '/usage');
    const r = await call(slow.secret, 'GET', '/usage');
    expect(r.status).toBe(429);
    expect(r.headers.get('retry-after')).toBe('60');
  });

  it('enrichissement en masse : job, lignes traitées, débit par ligne trouvée', async () => {
    const r = await call(keyA, 'POST', '/bulk/enrich', {
      items: [{ domain: 'pharma1.example.org' }, { domain: 'inconnu.example.org' }],
    });
    expect(r.status).toBe(202);
    expect(await runBulkBatch({ ...deps, db: h.app.db }, A.orgId, r.body.id)).toBe('done');
    const job = await call(keyA, 'GET', `/bulk/${r.body.id}`);
    expect(job.body).toMatchObject({ status: 'completed', done: 2, found: 1, credits: 0.1 });
    const results = await call(keyA, 'GET', `/bulk/${r.body.id}/results`);
    expect(results.body.items[0].result.company.website).toBe('pharma1.example.org');
    expect(results.body.items[1]).toMatchObject({ status: 'not_found', credits: 0 });
    expect((await call(keyB, 'GET', `/bulk/${r.body.id}`)).status).toBe(404);
  });

  it('OpenAPI 3.1 sans authentification', async () => {
    const r = await call(null, 'GET', '/openapi.json');
    expect(r.status).toBe(200);
    expect(r.body.openapi).toBe('3.1.0');
    expect(Object.keys(openApiDocument('x').paths)).toContain('/prospects/{id}');
  });

  it('webhooks : adresses internes refusées, signature vérifiable, reprises puis succès', async () => {
    for (const url of ['http://example.org/h', 'https://127.0.0.1/h', 'https://localhost/h'])
      expect(webhookInputSchema.safeParse({ url, events: ['suppression.added'] }).success).toBe(
        false,
      );
    const { webhook, secret } = await withTenant(h.app.db, A, (tx) =>
      createWebhook(
        tx,
        { ...A, keyring, mode: 'saas' },
        { url: 'https://hooks.example.org/scoutra', events: ['prospect.stage_changed'] },
      ),
    );
    await call(keyA, 'PATCH', `/prospects/${prospectA}`, { stage: 'contacted' });
    const [d] = await withTenant(h.app.db, A, (tx) =>
      tx
        .select()
        .from(schema.webhookDeliveries)
        .where(eq(schema.webhookDeliveries.webhookId, webhook.id)),
    );
    const sent: { headers: Record<string, string>; body: string }[] = [];
    let status = 500;
    const send = async (_u: string, headers: Record<string, string>, body: string) => {
      sent.push({ headers, body });
      return status;
    };
    const deliver = (now?: Date) =>
      deliverWebhook(h.app.db, {
        orgId: A.orgId,
        deliveryId: d!.id,
        keyring,
        mode: 'saas',
        send,
        now,
      });
    expect(await deliver()).toBe('retry');
    expect(await deliver()).toBe('skipped'); // pas encore dû
    status = 200;
    expect(await deliver(new Date(Date.now() + 60_000))).toBe('delivered');
    const last = sent.at(-1)!;
    expect(
      verifyWebhook(secret, last.headers, last.body, Number(last.headers['webhook-timestamp'])),
    ).toBe(true);
    expect(verifyWebhook(secret, last.headers, `${last.body} `)).toBe(false);
    expect(JSON.parse(last.body)).toMatchObject({
      type: 'prospect.stage_changed',
      data: { name: 'Atelier Démo API', stage: 'contacted' },
    });
  });
});

describe.skipIf(!info.available)('serveur MCP', () => {
  let h: ReturnType<typeof handles>;
  afterAll(async () => {
    if (h) await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  it('clé obligatoire ; outils filtrés par portée ; appel avec les mêmes contrôles', async () => {
    h = handles(info);
    const O = await seedOrgAndOwner(h.auth, 'mcp', 'SN');
    // L'API et le MCP ne sont pas compris dans l'offre gratuite : organisation en essai.
    await h.auth.db
      .update(schema.organizations)
      .set({ trialEligible: true })
      .where(eq(schema.organizations.id, O.orgId));
    const { secret } = await withTenant(h.app.db, O, (tx) =>
      createToken(tx, O, {
        name: 'mcp',
        scopes: ['index:read'],
        expiresInDays: 1,
        ratePerMinute: 600,
      }),
    );
    const deps: PlatformDeps = {
      db: h.app.db,
      boss: () => Promise.reject(new Error('inutile')),
      mode: 'saas',
      keyring,
      hashKey,
    };
    const rpc = async (method: string, params: unknown, key: string | null = secret) => {
      const res = await handleMcpRequest(
        deps,
        new Request('https://app.test.invalid/api/mcp', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            ...(key ? { authorization: `Bearer ${key}` } : {}),
          },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        }),
      );
      const text = await res.text();
      const json = text.startsWith('{') ? text : (/^data: (.*)$/m.exec(text)?.[1] ?? '{}');
      return { status: res.status, body: JSON.parse(json) as Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
    };
    expect((await rpc('tools/list', {}, null)).status).toBe(401);
    const list = await rpc('tools/list', {});
    const names = (list.body.result.tools as { name: string }[]).map((t) => t.name);
    expect(names).toContain('search_index');
    expect(names).toContain('check_contact_rules');
    expect(names).not.toContain('get_prospects');
    expect(names.join()).not.toMatch(/send/);
    const out = await rpc('tools/call', {
      name: 'check_contact_rules',
      arguments: { country: 'FR', audience: 'individual' },
    });
    const { data } = JSON.parse(out.body.result.content[0].text) as {
      data: {
        channels: { channel: string; allowed: boolean }[];
      };
    };
    expect(data.channels.find((c) => c.channel === 'email')!.allowed).toBe(false);
  });
});

describe.skipIf(!info.available)('offre gratuite', () => {
  let h: ReturnType<typeof handles>;
  afterAll(async () => {
    if (h) await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  it('pas d’API en gratuit ; 50 crédits par mois une fois l’essai terminé', async () => {
    h = handles(info);
    const O = await seedOrgAndOwner(h.auth, 'free', 'SN');
    await h.auth.db
      .update(schema.organizations)
      .set({ trialEligible: true })
      .where(eq(schema.organizations.id, O.orgId));
    await withTenant(h.app.db, O, async (tx) => {
      await ensureTrialCredits(tx, O.orgId);
      expect((await planFor(tx, new Date())).plan.code).toBe('research');
      await tx.update(schema.creditBuckets).set({ remainingMc: 0 });
      expect((await planFor(tx, new Date())).plan.code).toBe('free');
      await ensureTrialCredits(tx, O.orgId);
      await ensureTrialCredits(tx, O.orgId);
      expect(await walletBalanceMc(tx, O.orgId)).toBe(50_000);
    });
    const { secret } = await withTenant(h.app.db, O, (tx) =>
      createToken(tx, O, {
        name: 'f',
        scopes: ['usage:read'],
        expiresInDays: 1,
        ratePerMinute: 60,
      }),
    );
    const res = await handlePublicRequest(
      { db: h.app.db, boss: () => Promise.reject(new Error()), mode: 'saas', keyring, hashKey },
      new Request('https://app.test.invalid/api/public/v1/usage', {
        headers: { authorization: `Bearer ${secret}` },
      }),
      '/usage',
      'https://app.test.invalid',
    );
    expect(res.status).toBe(403);
  });
});
