import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { eq, grantCredits, schema, withTenant } from '@scoutra/db';
import { createBoss, type Boss } from '@scoutra/queue';
import {
  closeMissionRun,
  createMission,
  decideReview,
  missionInputSchema,
  missionSpec,
  nextRun,
  priorityOf,
  reviewQueue,
  runMission,
  todayAction,
  todayQueue,
} from '../src';
import { handles, seedOrgAndOwner } from '../../db/test/helpers';

const info = inject('db');

describe('missions : règles pures', () => {
  it('rythme : jours ouvrés sautent le week-end ; manuel : aucun passage', () => {
    const friday = new Date('2026-12-25T10:00:00Z');
    expect(nextRun('weekdays', friday)!.toISOString()).toBe('2026-12-28T06:00:00.000Z');
    expect(nextRun('weekly', friday)!.toISOString()).toBe('2027-01-01T06:00:00.000Z');
    expect(nextRun('manual', friday)).toBeNull();
  });
  it('cible venue de l’index, pays de la mission ; priorité bornée', () => {
    const spec = missionSpec(
      {
        objective: 'Salons de coiffure sans site',
        countries: ['SN'],
        target: { category: 'hair_salon', city: 'Thiès', noWebsite: true },
      },
      'FR',
    );
    expect(spec).toMatchObject({
      countries: ['SN'],
      keywords: ['hair_salon'],
      regions: ['Thiès'],
      signals: [{ key: 'no_website', required: true }],
    });
    expect(priorityOf(100, ['public_request'], 0)).toBe(100);
    expect(priorityOf(null, [], 60)).toBe(30);
  });
});

describe.skipIf(!info.available)('missions et file du jour', () => {
  let h: ReturnType<typeof handles>;
  let boss: Boss;
  let O: { orgId: string; userId: string };

  beforeAll(async () => {
    h = handles(info);
    boss = createBoss(info.appUrl);
    boss.on('error', () => undefined);
    await boss.start();
    O = await seedOrgAndOwner(h.auth, 'mission', 'SN');
    await withTenant(h.app.db, O, (tx) =>
      grantCredits(tx, {
        orgId: O.orgId,
        origin: 'pack',
        amountMc: 100_000,
        expiresAt: new Date(Date.now() + 864e5),
        ref: 'test',
      }),
    );
  });
  afterAll(async () => {
    await boss.stop({ graceful: false });
    await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  it('passage : recherche lancée dans le plafond ; bilan ; plafond atteint puis file traitée', async () => {
    const T = <R>(fn: Parameters<typeof withTenant<R>>[2]) => withTenant(h.app.db, O, fn);
    const mission = await T((tx) =>
      createMission(
        tx,
        O,
        missionInputSchema.parse({
          objective: 'Restaurants à Dakar',
          countries: ['SN'],
          creditCap: 6,
          perRun: 10,
          validateProspects: true,
        }),
      ),
    );
    const deps = { db: h.app.db, boss, mode: 'saas' as const };
    expect(await runMission(deps, O.orgId, mission.id)).toBe('launched');
    // Le passage suivant n'est pas dû : rien de plus.
    expect(await runMission(deps, O.orgId, mission.id)).toBe('none');
    const [run] = await T((tx) => tx.select().from(schema.missionRuns));
    const [campaign] = await T((tx) =>
      tx.select().from(schema.campaigns).where(eq(schema.campaigns.id, run!.campaignId!)),
    );
    expect(campaign).toMatchObject({ status: 'running', reservedMc: 6000 });
    // Un prospect livré par la recherche, puis clôture.
    const prospectId = await T(async (tx) => {
      const [p] = await tx
        .insert(schema.prospects)
        .values({
          organizationId: O.orgId,
          campaignId: campaign!.id,
          kind: 'company',
          prospectingModel: 'b2b',
          displayName: 'Chez Démo',
          countryCode: 'SN',
          dedupeKey: 'mission-demo',
          ownerUserId: O.userId,
          deliveredAt: new Date(),
          score: 80,
        })
        .returning({ id: schema.prospects.id });
      await tx
        .update(schema.campaigns)
        .set({ status: 'completed', deliveredCount: 1, consumedMc: 6000 })
        .where(eq(schema.campaigns.id, campaign!.id));
      expect(await closeMissionRun(tx, O.orgId, campaign!.id)).toBe(true);
      expect(await closeMissionRun(tx, O.orgId, campaign!.id)).toBe(false);
      return p!.id;
    });
    const [after] = await T((tx) => tx.select().from(schema.missions));
    expect(after).toMatchObject({ status: 'budget_reached', consumedMc: 6000 });

    const actor = { ...O, ownerOnly: null, canAssign: true };
    // Validation humaine : absent de la file tant qu'il n'est pas approuvé.
    expect((await T((tx) => todayQueue(tx, actor, { locale: 'fr', limit: 20 }))).items).toEqual([]);
    expect(await T((tx) => reviewQueue(tx, mission.id, null))).toHaveLength(1);
    await T((tx) => decideReview(tx, O, mission.id, null, prospectId, 'approve'));
    const queue = await T((tx) => todayQueue(tx, actor, { locale: 'fr', limit: 20 }));
    expect(queue.items[0]).toMatchObject({ prospectId, mission: { id: mission.id } });
    await T((tx) => todayAction(tx, actor, prospectId, { action: 'contacted' }));
    const done = await T((tx) => todayQueue(tx, actor, { locale: 'fr', limit: 20 }));
    expect(done).toMatchObject({ items: [], doneToday: 1 });
  });
});
