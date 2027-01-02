import { dataScope } from '@scoutra/auth';
import { listSamples, qualityOverview } from '@scoutra/crm';
import { withTenant } from '@scoutra/db';
import { scopeOf } from '@/server/campaigns';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

/** Tableau de bord qualité des fiches livrées. */
export const GET = apiRoute(
  { action: 'quality:read', rateLimit: { max: 30, windowMs: 60_000 } },
  async ({ ctx }) => {
    const owner = scopeOf(ctx, dataScope(ctx.role));
    const db = await appDb();
    const out = await withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, async (tx) => ({
      ...(await qualityOverview(tx, owner)),
      samples: await listSamples(tx),
    }));
    return json(out);
  },
);
