import { dataScope } from '@scoutra/auth';
import { createSample, sampleInputSchema } from '@scoutra/crm';
import { withTenant } from '@scoutra/db';
import { scopeOf } from '@/server/campaigns';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

/** Tire un échantillon de fiches livrées à contrôler à la main. */
export const POST = apiRoute(
  { action: 'quality:manage', body: sampleInputSchema, rateLimit: { max: 10, windowMs: 60_000 } },
  async ({ body, ctx }) => {
    const who = { orgId: ctx.orgId, userId: ctx.user.id };
    const db = await appDb();
    const sample = await withTenant(db, who, (tx) =>
      createSample(tx, { ...who, ownerOnly: scopeOf(ctx, dataScope(ctx.role)) }, body),
    );
    return json(sample, { status: 201 });
  },
);
