import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { PACKS, PLANS, type BillingEvent } from '@scoutra/billing';
import { schema, walletBalanceMc, withTenant } from '@scoutra/db';
import { handles, seedOrgAndOwner } from '../../db/test/helpers';
import { applyBillingEvent, planFor } from '../src';

const info = inject('db');
const DAY = 86_400_000;

describe.skipIf(!info.available)('événements d’un prestataire de paiement', () => {
  let h: ReturnType<typeof handles>;
  beforeAll(() => {
    h = handles(info);
  });
  afterAll(async () => {
    await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  let clock = Date.now() - 60_000;
  const at = () => new Date((clock += 1000)).toISOString();

  async function setup() {
    const { orgId } = await seedOrgAndOwner(h.auth, 'provider-events');
    const period = {
      periodStart: new Date().toISOString(),
      periodEnd: new Date(Date.now() + 30 * DAY).toISOString(),
    };
    const send = (e: Record<string, unknown>) =>
      applyBillingEvent(h.app.db, {
        eventId: `evt_${randomUUID()}`,
        occurredAt: at(),
        organizationId: orgId,
        ...e,
      } as BillingEvent);
    const state = () =>
      withTenant(h.app.db, { orgId }, async (tx) => ({
        plan: (await planFor(tx, new Date())).plan.code,
        credits: (await walletBalanceMc(tx, orgId)) / 1000,
        status: (await tx.select().from(schema.subscriptions))[0]?.status,
      }));
    const activate = () =>
      send({
        type: 'subscription.activated',
        plan: 'research',
        seats: 1,
        providerRef: 'sub_1',
        provider: 'dodo',
        ...period,
      });
    return { send, state, activate, period };
  }

  it('changement d’offre : seule la différence est créditée, les allers-retours ne cumulent rien', async () => {
    const t = await setup();
    await t.activate();
    const change = (plan: string, seats: number) =>
      t.send({
        type: 'subscription.plan_changed',
        plan,
        seats,
        providerRef: 'sub_1',
        ...t.period,
      });
    await change('pipeline', 3);
    expect(await t.state()).toMatchObject({
      plan: 'pipeline',
      credits: PLANS.pipeline.monthlyCredits,
    });
    await change('research', 1);
    await change('pipeline', 3);
    expect((await t.state()).credits).toBe(PLANS.pipeline.monthlyCredits);
  });

  it('impayé : accès gardé en grâce, coupé ensuite, rendu à la régularisation', async () => {
    const t = await setup();
    await t.activate();
    await t.send({ type: 'subscription.past_due', providerRef: 'sub_1' });
    expect(await t.state()).toMatchObject({ status: 'past_due', plan: 'research' });
    await t.send({ type: 'subscription.on_hold', providerRef: 'sub_1' });
    expect(await t.state()).toMatchObject({ status: 'on_hold', plan: 'free' });
    await t.activate();
    expect(await t.state()).toMatchObject({
      status: 'active',
      plan: 'research',
      credits: PLANS.research.monthlyCredits,
    });
    // Un événement d'un AUTRE abonnement ne coupe rien.
    expect(await t.send({ type: 'subscription.canceled', providerRef: 'sub_ancien' })).toBe(
      'stale',
    );
    expect((await t.state()).status).toBe('active');
  });

  it('litige sur l’abonnement : crédits retirés, rendus s’il est gagné ; perdu : résilié', async () => {
    const t = await setup();
    await t.activate();
    const dispute = (state: string, ref = 'pay_1') =>
      t.send({
        type: 'payment.reversed',
        eventId: `rev:${state}:${ref}`,
        state,
        target: 'subscription',
        paymentRef: ref,
        paidAt: new Date().toISOString(),
      });
    await dispute('dispute_opened');
    expect(await t.state()).toMatchObject({ plan: 'free', credits: 0, status: 'on_hold' });
    expect(await dispute('dispute_opened')).toBe('duplicate');
    await dispute('dispute_won');
    expect(await t.state()).toMatchObject({
      plan: 'research',
      credits: PLANS.research.monthlyCredits,
      status: 'active',
    });
    await dispute('dispute_lost', 'pay_2');
    expect(await t.state()).toMatchObject({ plan: 'free', credits: 0, status: 'canceled' });
  });

  it('pack remboursé : seuls ses crédits sont retirés ; ancien mois remboursé : sans effet', async () => {
    const t = await setup();
    await t.activate();
    const pack = { type: 'pack.purchased', pack: 'pack_500', paymentRef: 'pay_pack' };
    expect(await t.send(pack)).toBe('applied');
    // Même paiement annoncé deux fois : un seul crédit.
    expect(await t.send(pack)).toBe('duplicate');
    const total = PLANS.research.monthlyCredits + PACKS[0]!.credits;
    expect((await t.state()).credits).toBe(total);
    const refund = (target: string, ref: string, paidAt: string) =>
      t.send({
        type: 'payment.reversed',
        eventId: `rev:refunded:${ref}`,
        state: 'refunded',
        target,
        paymentRef: ref,
        paidAt,
      });
    await refund('subscription', 'pay_old', new Date(Date.now() - 40 * DAY).toISOString());
    expect((await t.state()).credits).toBe(total);
    await refund('pack', 'pay_pack', new Date().toISOString());
    expect(await t.state()).toMatchObject({
      plan: 'research',
      credits: PLANS.research.monthlyCredits,
      status: 'active',
    });
  });
});
