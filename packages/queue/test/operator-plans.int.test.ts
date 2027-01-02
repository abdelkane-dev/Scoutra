import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { PLANS } from '@scoutra/billing';
import {
  eq,
  operatorAudit,
  schema,
  setPlatformOperator,
  walletBalanceMc,
  withTenant,
} from '@scoutra/db';
import { handles, seedOrgAndOwner } from '../../db/test/helpers';
import { applyBillingEvent, applyOperatorPlan, planFor, runManualRenewals } from '../src';

const info = inject('db');
const DAY = 86_400_000;

describe.skipIf(!info.available)('formules attribuées à la main', () => {
  let h: ReturnType<typeof handles>;
  let op: string;

  beforeAll(async () => {
    h = handles(info);
    op = randomUUID();
    const email = `op-plans-${op}@test.invalid`;
    await h.auth.db.insert(schema.users).values({ id: op, name: 'Op', email });
    await setPlatformOperator(h.migrator.db, email, true);
    await h.auth.db
      .update(schema.users)
      .set({ twoFactorEnabled: true })
      .where(eq(schema.users.id, op));
  });
  afterAll(async () => {
    await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  const state = (orgId: string, now = new Date()) =>
    withTenant(h.app.db, { orgId }, async (tx) => ({
      plan: (await planFor(tx, now)).plan.code,
      credits: (await walletBalanceMc(tx, orgId, now)) / 1000,
      sub: (await tx.select().from(schema.subscriptions))[0],
      audit: (await tx.select().from(schema.auditLog)).map((a) => a.action),
    }));

  const req = <T extends object>(orgId: string, r: T) => ({
    operatorId: op,
    orgId,
    requestId: randomUUID(),
    reason: 'virement reçu',
    ...r,
  });

  it('attribue, ne rejoue pas, renouvelle, change de formule puis résilie', async () => {
    const T = await seedOrgAndOwner(h.auth, 'manual');
    const assign = req(T.orgId, {
      action: 'assign' as const,
      plan: 'research' as const,
      months: 2,
      reference: 'FAC-001',
    });
    const first = await applyOperatorPlan(h.app.db, assign);
    expect(first).toMatchObject({ applied: true, plan: 'research', status: 'active' });
    expect((await applyOperatorPlan(h.app.db, assign)).applied).toBe(false);
    let s = await state(T.orgId);
    expect(s).toMatchObject({ plan: 'research', credits: PLANS.research.monthlyCredits });
    expect(s.sub).toMatchObject({ provider: 'manual', providerRef: 'FAC-001' });
    expect(s.audit).toContain('operator.plan_assigned');

    await expect(
      applyOperatorPlan(h.app.db, { ...assign, requestId: randomUUID() }),
    ).rejects.toMatchObject({ message: 'already_active' });

    const before = s.sub!.contractEnd!;
    const renewed = await applyOperatorPlan(
      h.app.db,
      req(T.orgId, { action: 'renew' as const, months: 3, reference: 'FAC-002' }),
    );
    expect(renewed.contractEnd!.getTime()).toBeGreaterThan(before.getTime() + 80 * DAY);

    await applyOperatorPlan(
      h.app.db,
      req(T.orgId, { action: 'assign' as const, plan: 'api_scale' as const, reference: 'FAC-003' }),
    );
    s = await state(T.orgId);
    // L'ancien forfait est retiré : seuls les crédits de la nouvelle formule restent.
    expect(s).toMatchObject({ plan: 'api_scale', credits: PLANS.api_scale.monthlyCredits });

    await applyOperatorPlan(
      h.app.db,
      req(T.orgId, { action: 'cancel' as const, when: 'now' as const }),
    );
    s = await state(T.orgId);
    expect(s).toMatchObject({ plan: 'free', credits: 0 });
    expect(s.audit).toContain('operator.plan_canceled');
    const log = await operatorAudit(h.app.db, op, { limit: 100 });
    expect(log.map((l) => (l as unknown as { action: string }).action)).toEqual(
      expect.arrayContaining(['plan.assigned', 'plan.renewed', 'plan.canceled']),
    );
  });

  it('ouvre le mois suivant, puis clôt à l’échéance ; le balayage est idempotent', async () => {
    const T = await seedOrgAndOwner(h.auth, 'cycle');
    await applyOperatorPlan(
      h.app.db,
      req(T.orgId, {
        action: 'assign' as const,
        plan: 'pipeline' as const,
        months: 2,
        reference: 'FAC-010',
      }),
    );
    const month2 = new Date(Date.now() + 35 * DAY);
    // Le balayage SQL lit l'heure de la base : on vieillit la période en cours.
    const age = (end: Date) =>
      withTenant(h.app.db, { orgId: T.orgId }, (tx) =>
        tx.update(schema.subscriptions).set({ periodEnd: end }),
      );
    await age(new Date(Date.now() - 1000));
    await runManualRenewals(h.app.db, month2);
    await runManualRenewals(h.app.db, month2);
    let s = await state(T.orgId, month2);
    expect(s.plan).toBe('pipeline');
    expect(s.sub!.periodStart.getTime()).toBeGreaterThan(Date.now() + 27 * DAY);
    expect(s.credits).toBeGreaterThanOrEqual(PLANS.pipeline.monthlyCredits);
    expect(s.credits).toBeLessThanOrEqual(PLANS.pipeline.monthlyCredits * 2);

    const after = new Date(Date.now() + 70 * DAY);
    expect((await state(T.orgId, after)).plan).toBe('free');
    await age(new Date(Date.now() - 1000));
    await runManualRenewals(h.app.db, after);
    s = await state(T.orgId, after);
    expect(s.sub!.status).toBe('canceled');
  });

  it('résiliation à l’échéance : la formule reste jusqu’à la fin de la période', async () => {
    const T = await seedOrgAndOwner(h.auth, 'end');
    await applyOperatorPlan(
      h.app.db,
      req(T.orgId, {
        action: 'assign' as const,
        plan: 'research' as const,
        months: 6,
        reference: 'FAC-020',
      }),
    );
    const out = await applyOperatorPlan(
      h.app.db,
      req(T.orgId, { action: 'cancel' as const, when: 'period_end' as const }),
    );
    expect(out.contractEnd).toEqual(out.periodEnd);
    expect((await state(T.orgId)).plan).toBe('research');
  });

  it('refuse : non-opérateur, sa propre organisation, date future, sièges, prestataire', async () => {
    const T = await seedOrgAndOwner(h.auth, 'refus');
    const assign = req(T.orgId, {
      action: 'assign' as const,
      plan: 'research' as const,
      reference: 'FAC-030',
    });
    await expect(
      applyOperatorPlan(h.app.db, { ...assign, operatorId: T.userId }),
    ).rejects.toMatchObject({ code: 'forbidden' });
    await expect(
      applyOperatorPlan(h.app.db, { ...assign, startsAt: new Date(Date.now() + DAY) }),
    ).rejects.toMatchObject({ message: 'start_date' });
    await expect(applyOperatorPlan(h.app.db, { ...assign, seats: 3 })).rejects.toMatchObject({
      code: 'invalid_input',
    });
    expect((await state(T.orgId)).sub).toBeUndefined();

    await h.auth.db
      .insert(schema.members)
      .values({ organizationId: T.orgId, userId: op, role: 'admin' });
    await expect(applyOperatorPlan(h.app.db, assign)).rejects.toMatchObject({
      message: 'own_organization',
    });
    expect((await state(T.orgId)).sub).toBeUndefined();

    const P = await seedOrgAndOwner(h.auth, 'provider');
    await applyBillingEvent(h.app.db, {
      type: 'subscription.activated',
      eventId: `evt_${randomUUID()}`,
      occurredAt: new Date().toISOString(),
      organizationId: P.orgId,
      plan: 'research',
      seats: 1,
      periodStart: new Date().toISOString(),
      periodEnd: new Date(Date.now() + 30 * DAY).toISOString(),
      providerRef: 'sub_1',
    });
    await expect(applyOperatorPlan(h.app.db, { ...assign, orgId: P.orgId })).rejects.toMatchObject({
      message: 'provider_managed',
    });
  });
});
