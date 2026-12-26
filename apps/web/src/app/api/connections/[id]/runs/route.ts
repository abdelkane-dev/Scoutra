import { z } from 'zod';
import { withTenant } from '@scoutra/db';
import { listSyncRuns } from '@scoutra/platform';
import { apiRoute, json } from '@/server/http';
import { hubDeps, tenantOf } from '@/server/hub';

export const dynamic = 'force-dynamic';

const params = z.object({ id: z.uuid() });

/** Journal des 100 dernières exécutions. */
export const GET = apiRoute(
  { action: 'integration:manage', params },
  async ({ params: p, ctx }) => {
    const deps = await hubDeps();
    const items = await withTenant(deps.db, tenantOf(ctx), (tx) => listSyncRuns(tx, p.id));
    return json({ items });
  },
);
