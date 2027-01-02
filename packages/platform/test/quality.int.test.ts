import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import {
  accuracy,
  createSample,
  getSample,
  listSamples,
  qualityOverview,
  setVerdict,
  wilson,
} from '@scoutra/crm';
import { operatorQuality, schema, setPlatformOperator, withTenant } from '@scoutra/db';
import { handles, seedOrgAndOwner } from '../../db/test/helpers';

const info = inject('db');

describe('exactitude : intervalle de confiance, rien sous 30 fiches', () => {
  it('Wilson reste dans [0, 1] et encadre la proportion', () => {
    for (const [c, n] of [
      [0, 30],
      [30, 30],
      [45, 50],
    ] as const) {
      const i = wilson(c, n);
      expect(i.low).toBeGreaterThanOrEqual(0);
      expect(i.high).toBeLessThanOrEqual(1);
      expect(i.low).toBeLessThanOrEqual(c / n);
      expect(i.high).toBeGreaterThanOrEqual(c / n - 1e-9);
    }
    expect(wilson(45, 50).low).toBeCloseTo(0.786, 2);
    expect(accuracy(29, 29)).toMatchObject({ rate: null, interval: null });
    expect(accuracy(27, 30).rate).toBeCloseTo(0.9);
  });
});

describe.skipIf(!info.available)('tableau de bord qualité', () => {
  let h: ReturnType<typeof handles>;
  let O: { orgId: string; userId: string };
  let B: { orgId: string; userId: string };
  const T = <R>(fn: Parameters<typeof withTenant<R>>[2]) => withTenant(h.app.db, O, fn);

  beforeAll(async () => {
    h = handles(info);
    O = await seedOrgAndOwner(h.auth, 'quality', 'SN');
    B = await seedOrgAndOwner(h.auth, 'quality-b', 'SN');
    await T(async (tx) => {
      const rows = await tx
        .insert(schema.prospects)
        .values(
          Array.from({ length: 35 }, (_, i) => ({
            organizationId: O.orgId,
            kind: 'company',
            prospectingModel: 'b2b',
            displayName: `Q ${i}`,
            countryCode: 'BF',
            dedupeKey: `q-${i}`,
            attributes: { category: i % 2 ? 'restaurant' : 'garage' },
            deliveredAt: new Date(),
          })),
        )
        .returning();
      await tx.insert(schema.contacts).values(
        rows.map((p, i) => ({
          organizationId: O.orgId,
          prospectId: p.id,
          channel: 'email' as const,
          valueEncrypted: {},
          valueHash: randomBytes(32).toString('hex'),
          verificationStatus: i < 7 ? ('valid' as const) : ('unknown' as const),
        })),
      );
    });
  });
  afterAll(async () => {
    await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  it('niveaux, métiers, échantillon contrôlé, isolation', async () => {
    const before = await T((tx) => qualityOverview(tx, null));
    expect(before).toMatchObject({ delivered: 35, bounces: 0 });
    expect(before.total).toMatchObject({ contacts: 35, verified: 7, unverified: 28 });
    expect(before.byCategory.map((r) => r.key).sort()).toEqual(['garage', 'restaurant']);
    expect(before.byCountry).toEqual([expect.objectContaining({ key: 'BF', contacts: 35 })]);
    expect(before.accuracy.rate).toBeNull();

    const sample = await T((tx) => createSample(tx, { ...O, ownerOnly: null }, { size: 35 }));
    const { items } = await T((tx) => getSample(tx, null, sample.id));
    expect(items).toHaveLength(35);
    for (const [i, item] of items.entries())
      await T((tx) =>
        setVerdict(tx, O, sample.id, {
          itemId: item.id,
          verdict: i < 30 ? 'correct' : i < 33 ? 'incorrect' : 'unknown',
        }),
      );
    const after = await T((tx) => qualityOverview(tx, null));
    expect(after.accuracy).toMatchObject({ judged: 33, correct: 30 });
    expect(after.accuracy.interval!.low).toBeLessThan(after.accuracy.rate!);
    const [listed] = await T((tx) => listSamples(tx));
    expect(listed).toMatchObject({ size: 35, pending: 0, unknown: 2 });

    const other = await withTenant(h.app.db, B, (tx) => qualityOverview(tx, null));
    expect(other).toMatchObject({ delivered: 0, accuracy: { judged: 0 } });
    expect(other.total.contacts).toBe(0);
    await expect(withTenant(h.app.db, B, (tx) => getSample(tx, null, sample.id))).rejects.toThrow();
  });

  it('agrégat opérateur refusé à qui n’est pas opérateur', async () => {
    await expect(operatorQuality(h.app.db, O.userId)).rejects.toThrow();
  });

  it('agrégat opérateur : comptes par pays seulement', async () => {
    const id = randomUUID();
    const email = `op-q-${id}@test.invalid`;
    await h.auth.db.insert(schema.users).values({ id, name: 'Op', email, twoFactorEnabled: true });
    await setPlatformOperator(h.migrator.db, email, true);
    const rows = await operatorQuality(h.app.db, id);
    const bf = rows.find((r) => r.country === 'BF')!;
    expect(bf).toMatchObject({ contacts: 35, verified: 7, judged: 33, correct: 30 });
    expect(JSON.stringify(rows)).not.toContain(O.orgId);
  });
});
