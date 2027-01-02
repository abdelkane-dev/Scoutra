import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { mockLlmClient } from '@scoutra/ai';
import { createKeyring } from '@scoutra/crypto';
import { grantCredits, schema, walletBalanceMc, withTenant } from '@scoutra/db';
import { createBoss, type Boss } from '@scoutra/queue';
import {
  addColumn,
  applyFormula,
  columnInputSchema,
  createTable,
  estimateColumn,
  getTable,
  runColumn,
  runTableBatch,
  type TableDeps,
} from '../src';
import { handles, seedOrgAndOwner } from '../../db/test/helpers';

const info = inject('db');

describe('formules : remplacement seulement, aucune évaluation', () => {
  it('champs, colonnes et accolades inconnues', () => {
    expect(applyFormula('{Nom} à {ville} {x} ${process.env}', { name: 'A', city: 'Dakar' })).toBe(
      'A à Dakar  $',
    );
  });
});

describe.skipIf(!info.available)('tables d’enrichissement', () => {
  let h: ReturnType<typeof handles>;
  let boss: Boss;
  let O: { orgId: string; userId: string };
  let deps: TableDeps;
  const keyring = createKeyring(1, { 1: randomBytes(32).toString('base64') });
  const hashKey = randomBytes(32);

  beforeAll(async () => {
    h = handles(info);
    boss = createBoss(info.appUrl);
    boss.on('error', () => undefined);
    await boss.start();
    O = await seedOrgAndOwner(h.auth, 'tables', 'SN');
    deps = {
      db: h.app.db,
      mode: 'saas',
      keyring,
      hashKey,
      llm: mockLlmClient(() => ({ answer: null, evidence: null })),
      verify: { resolveMx: async () => ['mx.example.org'] },
      readSite: async (domain) =>
        domain === 'a.example.org'
          ? {
              domain,
              reachable: true,
              robotsDisallowed: false,
              https: true,
              emails: ['contact@a.example.org'],
              phones: [],
              socialLinks: [],
              signals: [],
              pages: [],
              fetchedPages: 1,
            }
          : null,
    };
    await withTenant(h.app.db, O, async (tx) => {
      await grantCredits(tx, {
        orgId: O.orgId,
        origin: 'pack',
        amountMc: 5000,
        expiresAt: new Date(Date.now() + 864e5),
        ref: 'test',
      });
      await tx.insert(schema.prospects).values(
        ['a', 'b'].map((n) => ({
          organizationId: O.orgId,
          kind: 'company',
          prospectingModel: 'b2b',
          displayName: `Table ${n}`,
          countryCode: 'SN',
          websiteDomain: `${n}.example.org`,
          dedupeKey: `table-${n}`,
          deliveredAt: new Date(),
        })),
      );
    });
  });
  afterAll(async () => {
    await boss.stop({ graceful: false });
    await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  it('coût annoncé = plafond ; débit des seuls résultats ; valeur chiffrée en base', async () => {
    const T = <R>(fn: Parameters<typeof withTenant<R>>[2]) => withTenant(h.app.db, O, fn);
    const who = { ...O, ownerOnly: null };
    const table = await T((tx) =>
      createTable(tx, who, { name: 'Essai', source: { type: 'prospects' } }),
    );
    expect(table.rowCount).toBe(2);
    const column = await T((tx) =>
      addColumn(
        tx,
        who,
        table.id,
        columnInputSchema.parse({
          name: 'Email',
          kind: 'cascade',
          config: { providers: ['website'] },
        }),
      ),
    );
    expect(await T((tx) => estimateColumn(tx, column.id, null))).toEqual({
      cells: 2,
      low: 0,
      high: 2,
    });
    const before = await T((tx) => walletBalanceMc(tx, O.orgId));
    await runColumn(h.app.db, async () => boss, { ...who, mode: 'saas' }, table.id, {
      columnId: column.id,
    });
    expect(await runTableBatch(deps, O.orgId, column.id)).toBe('done');
    // MX seul : « non vérifié », rendu gratuitement.
    expect(await T((tx) => walletBalanceMc(tx, O.orgId))).toBe(before);
    const view = await T((tx) =>
      getTable(tx, { orgId: O.orgId, keyring, hashKey, ownerOnly: null }, table.id),
    );
    const cells = view.rows.map((r) => r.cells[column.id] as { value: string; state: string });
    expect(cells.map((c) => c.state).sort()).toEqual(['not_found', 'unverified']);
    expect(cells.find((c) => c.value)!.value).toBe('contact@a.example.org');
    const raw = await T((tx) => tx.select().from(schema.tableCells));
    expect(JSON.stringify(raw)).not.toContain('contact@a');
  });

  it('seule une valeur vérifiée est débitée ; catch-all « probable » gratuit', async () => {
    const T = <R>(fn: Parameters<typeof withTenant<R>>[2]) => withTenant(h.app.db, O, fn);
    const who = { ...O, ownerOnly: null };
    for (const [answer, state, debit] of [
      ['catch_all', 'probable', 0],
      ['safe', 'done', 1000],
      ['invalid', 'not_found', 0],
    ] as const) {
      const table = await T((tx) =>
        createTable(tx, who, { name: answer, source: { type: 'prospects' } }),
      );
      const column = await T((tx) =>
        addColumn(
          tx,
          who,
          table.id,
          columnInputSchema.parse({
            name: 'Email',
            kind: 'cascade',
            config: { providers: ['website'] },
          }),
        ),
      );
      const before = await T((tx) => walletBalanceMc(tx, O.orgId));
      await runColumn(h.app.db, async () => boss, { ...who, mode: 'saas' }, table.id, {
        columnId: column.id,
      });
      const verify = { ...deps.verify!, reacher: async () => answer };
      await runTableBatch({ ...deps, verify }, O.orgId, column.id);
      expect(await T((tx) => walletBalanceMc(tx, O.orgId))).toBe(before - debit);
      const view = await T((tx) =>
        getTable(tx, { orgId: O.orgId, keyring, hashKey, ownerOnly: null }, table.id),
      );
      const states = view.rows.map((r) => (r.cells[column.id] as { state: string }).state);
      expect(states).toContain(state);
    }
  });
});
