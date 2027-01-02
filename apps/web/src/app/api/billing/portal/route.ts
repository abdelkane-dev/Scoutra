import { AppError } from '@scoutra/core';
import { schema, withTenant } from '@scoutra/db';
import { appDb } from '@/server/db';
import { getEnv } from '@/server/env';
import { apiRoute, json } from '@/server/http';
import { getPaymentProvider } from '@/server/payments';

export const dynamic = 'force-dynamic';

/** Portail client du prestataire (carte, factures, résiliation) de l'abonnement payé par carte. */
export const POST = apiRoute(
  { action: 'billing:manage', rateLimit: { max: 10, windowMs: 60_000 } },
  async ({ ctx }) => {
    const provider = getPaymentProvider();
    if (!provider?.createPortal) throw new AppError('not_found');
    const [sub] = await withTenant(await appDb(), { orgId: ctx.orgId, userId: ctx.user.id }, (tx) =>
      tx.select().from(schema.subscriptions),
    );
    if (!sub || sub.provider !== provider.code || !sub.providerRef)
      throw new AppError('conflict', 'no_subscription');
    const back = new URL('/settings/billing', getEnv().BETTER_AUTH_URL).toString();
    return json(await provider.createPortal(sub.providerRef, back));
  },
);
