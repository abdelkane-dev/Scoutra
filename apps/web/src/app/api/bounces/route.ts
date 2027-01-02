import { dataScope } from '@scoutra/auth';
import {
  BOUNCE_POLICY,
  bounceInputSchema,
  listBounces,
  refundAllowance,
  reportBounce,
} from '@scoutra/crm';
import { withTenant } from '@scoutra/db';
import { cryptoKeys, scopeOf } from '@/server/campaigns';
import { appDb } from '@/server/db';
import { getEnv } from '@/server/env';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

/** Journal des rebonds et faux numéros, plafond de remboursement en cours. */
export const GET = apiRoute({ action: 'prospect:read' }, async ({ ctx }) => {
  const owner = scopeOf(ctx, dataScope(ctx.role));
  const db = await appDb();
  const out = await withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, async (tx) => ({
    items: await listBounces(tx, owner),
    allowance: await refundAllowance(tx),
  }));
  return json({
    items: out.items,
    policy: {
      windowDays: BOUNCE_POLICY.windowDays,
      capCredits: out.allowance.capMc / 1000,
      refundedCredits: out.allowance.usedMc / 1000,
    },
  });
});

/** « Ça a rebondi » / « faux numéro » : par coordonnée de fiche, ou par valeur. */
export const POST = apiRoute(
  { action: 'prospect:write', body: bounceInputSchema, rateLimit: { max: 30, windowMs: 60_000 } },
  async ({ body, ctx }) => {
    const owner = scopeOf(ctx, dataScope(ctx.role));
    const db = await appDb();
    const results = await withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, (tx) =>
      reportBounce(
        tx,
        {
          orgId: ctx.orgId,
          userId: ctx.user.id,
          ownerOnly: owner,
          source: 'manual',
          mode: getEnv().SCOUTRA_MODE,
          ...cryptoKeys(),
        },
        body,
      ),
    );
    return json({ results }, { status: results.length ? 201 : 200 });
  },
);
