import { z } from 'zod';
import { PLANS } from '@scoutra/billing';
import { AppError } from '@scoutra/core';
import { schema, withTenant, writeAudit } from '@scoutra/db';
import { appDb } from '@/server/db';
import { getEnv } from '@/server/env';
import { apiRoute, json } from '@/server/http';
import { getPaymentProvider } from '@/server/payments';

export const dynamic = 'force-dynamic';

const body = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('plan'),
      plan: z.enum(['research', 'pipeline', 'api_scale', 'api_volume']),
      seats: z.int().min(1).max(500).optional(),
      /** Exigé pour changer une offre déjà payée (prélèvement immédiat du prorata). */
      confirmChange: z.boolean().optional(),
    })
    .strict(),
  z
    .object({ kind: z.literal('pack'), pack: z.enum(['pack_500', 'pack_2500', 'pack_10000']) })
    .strict(),
]);

/**
 * Paiement par carte : page hébergée du prestataire, ou changement d'offre de l'abonnement en
 * cours. Rien n'est crédité ici : seuls les webhooks signés ouvrent les droits.
 */
export const POST = apiRoute(
  { action: 'billing:manage', body, rateLimit: { max: 10, windowMs: 60_000 } },
  async ({ body, ctx }) => {
    const env = getEnv();
    const provider = getPaymentProvider();
    if (!provider) throw new AppError('not_found');
    const db = await appDb();
    const who = { orgId: ctx.orgId, userId: ctx.user.id };
    const [sub] = await withTenant(db, who, (tx) => tx.select().from(schema.subscriptions));
    const ended =
      !sub ||
      sub.status === 'canceled' ||
      (sub.provider === 'manual' && (sub.contractEnd ?? sub.periodEnd) <= new Date());
    const live = ended ? null : sub;
    const audit = (action: string) =>
      withTenant(db, who, (tx) =>
        writeAudit(tx, {
          orgId: ctx.orgId,
          actorType: 'user',
          actorUserId: ctx.user.id,
          action,
          targetType: 'organization',
          targetId: ctx.orgId,
          metadata: { ...body, provider: provider.code },
        }),
      );
    let seats = 1;
    if (body.kind === 'plan') {
      const plan = PLANS[body.plan];
      seats = body.seats ?? plan.includedSeats;
      if (
        seats < plan.includedSeats ||
        (plan.extraSeatPriceUsd === null && seats !== plan.includedSeats)
      )
        throw new AppError('invalid_input', 'seats');
      if (live?.provider === 'manual') throw new AppError('conflict', 'managed_offline');
      if (live && live.provider === provider.code && live.providerRef) {
        if (live.plan === body.plan && live.seats === seats)
          throw new AppError('conflict', 'already_active');
        if (!body.confirmChange) throw new AppError('conflict', 'confirm_plan_change');
        if (!provider.changePlan) throw new AppError('conflict', 'provider_refused');
        await provider.changePlan(live.providerRef, { plan: body.plan, seats });
        await audit('billing.plan_change_requested');
        return json({ changed: true });
      }
    }
    const back = new URL('/settings/billing', env.BETTER_AUTH_URL).toString();
    const out = await provider.createCheckout({
      organizationId: ctx.orgId,
      item:
        body.kind === 'plan'
          ? { kind: 'plan', plan: body.plan, seats }
          : { kind: 'pack', pack: body.pack },
      successUrl: `${back}?checkout=done`,
      cancelUrl: back,
      customer: { email: ctx.user.email, name: ctx.user.name },
    });
    await audit('billing.checkout_created');
    return json(out);
  },
);
