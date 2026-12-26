/** Revue B5 : sans `credits:spend`, une clé ne dépense jamais de crédits. */
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createKeyring } from '@scoutra/crypto';
import { eq, grantCredits, schema, sql, walletBalanceMc, withTenant } from '@scoutra/db';
import {
  createToken,
  handleMcpRequest,
  handlePublicRequest,
  type ApiScope,
  type PlatformDeps,
} from '../src';
import { ROUTES } from '../src/api/routes';
import { handles, seedOrgAndOwner } from '../../db/test/helpers';

const info = inject('db');
const keyring = createKeyring(1, { 1: randomBytes(32).toString('base64') });
const hashKey = randomBytes(32);

it('les routes qui dépensent exigent credits:spend', () => {
  expect(ROUTES.filter((r) => r.spends).map((r) => `${r.method} ${r.path}`)).toEqual([
    'POST /index/search',
    'POST /companies/enrich',
    'POST /bulk/enrich',
    'POST /campaigns/:id/launch',
    'POST /missions',
  ]);
});

describe.skipIf(!info.available)('portée credits:spend', () => {
  let h: ReturnType<typeof handles>;
  let deps: PlatformDeps;
  let O: { orgId: string; userId: string };
  let readOnlyKey: string;

  const key = (scopes: ApiScope[]) =>
    withTenant(h.app.db, O, (tx) =>
      createToken(tx, O, { name: 'k', scopes, expiresInDays: 1, ratePerMinute: 600 }),
    );
  const balance = () => withTenant(h.app.db, O, (tx) => walletBalanceMc(tx, O.orgId));
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await handlePublicRequest(
      deps,
      new Request(`https://app.test.invalid/api/public/v1${path}`, {
        method,
        headers: {
          authorization: `Bearer ${readOnlyKey}`,
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      }),
      path.split('?')[0]!,
      'https://app.test.invalid',
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- réponses JSON variées en test
    return { status: res.status, body: (await res.json()) as any };
  };
  const rpc = async (method: string, params: unknown) => {
    const res = await handleMcpRequest(
      deps,
      new Request('https://app.test.invalid/api/mcp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          authorization: `Bearer ${readOnlyKey}`,
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      }),
    );
    const text = await res.text();
    const json = text.startsWith('{') ? text : (/^data: (.*)$/m.exec(text)?.[1] ?? '{}');
    return JSON.parse(json) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  };

  beforeAll(async () => {
    h = handles(info);
    deps = {
      db: h.app.db,
      boss: () => Promise.reject(new Error('inutile')),
      mode: 'saas',
      keyring,
      hashKey,
    };
    O = await seedOrgAndOwner(h.auth, 'spend', 'SN');
    await h.auth.db
      .update(schema.organizations)
      .set({ trialEligible: true })
      .where(eq(schema.organizations.id, O.orgId));
    await withTenant(h.app.db, O, (tx) =>
      grantCredits(tx, {
        orgId: O.orgId,
        origin: 'pack',
        amountMc: 10_000,
        expiresAt: new Date(Date.now() + 864e5),
        ref: 'test',
      }),
    );
    readOnlyKey = (await key(['index:read', 'missions:write', 'missions:read'])).secret;
  });
  afterAll(async () => {
    if (h) await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  it('API : 403 explicite sur chaque opération payante, solde intact, aperçu permis', async () => {
    const before = await balance();
    for (const [path, body] of [
      ['/index/search', { filters: { country: 'SN' } }],
      ['/companies/enrich', { domain: 'exemple.sn', country: 'SN' }],
      ['/bulk/enrich', { items: [{ domain: 'exemple.sn', country: 'SN' }] }],
      [`/campaigns/${randomUUID()}/launch`, {}],
      ['/missions', { objective: 'Restaurants à Dakar', countries: ['SN'] }],
    ] as const) {
      const r = await call('POST', path, body);
      expect([path, r.status]).toEqual([path, 403]);
      expect(r.body.error.requiredScope).toBe('credits:spend');
      expect(r.body.error.message).toContain('credits:spend');
    }
    expect((await call('GET', '/index/preview?country=SN')).status).toBe(200);
    expect(await balance()).toBe(before);
  });

  it('MCP : outils payants masqués, recherche complète refusée, aperçu permis', async () => {
    const list = await rpc('tools/list', {});
    const names = (list.result.tools as { name: string }[]).map((t) => t.name);
    expect(names).toContain('search_index');
    for (const t of ['get_company', 'enrich', 'launch_campaign', 'create_mission'])
      expect(names).not.toContain(t);
    const full = await rpc('tools/call', {
      name: 'search_index',
      arguments: { country: 'SN', detail: 'full' },
    });
    expect(full.result.isError).toBe(true);
    expect(JSON.parse(full.result.content[0].text).error.requiredScope).toBe('credits:spend');
    const preview = await rpc('tools/call', {
      name: 'search_index',
      arguments: { country: 'SN' },
    });
    expect(preview.result.isError).toBeUndefined();
  });

  it('migration 0029 : les clés qui pouvaient dépenser reçoivent la portée, pas les autres', async () => {
    const reader = (await key(['index:read'])).key.id;
    const launcher = (await key(['missions:write'])).key.id;
    const usage = (await key(['usage:read'])).key.id;
    const file = new URL('../../db/migrations/0029_credits_spend_scope.sql', import.meta.url);
    const statements = readFileSync(file, 'utf8').split('--> statement-breakpoint');
    await h.migrator.db.transaction(async (tx) => {
      // Test uniquement : le SQL vient du fichier de migration du dépôt.
      for (const s of statements) await tx.execute(sql.raw(s)); // eslint-disable-line no-restricted-properties
    });
    const rows = await withTenant(h.app.db, O, (tx) => tx.select().from(schema.apiTokens));
    const scopes = (id: string) => rows.find((r) => r.id === id)!.scopes;
    expect(scopes(reader)).toEqual(['index:read', 'credits:spend']);
    expect(scopes(launcher)).toEqual(['missions:write', 'credits:spend']);
    expect(scopes(usage)).toEqual(['usage:read']);
    // La RLS forcée est bien rétablie.
    const r = await h.migrator.db.execute(
      sql`SELECT relforcerowsecurity AS forced FROM pg_class WHERE relname = 'api_tokens'`,
    );
    expect(r.rows[0]).toEqual({ forced: true });
  });
});
