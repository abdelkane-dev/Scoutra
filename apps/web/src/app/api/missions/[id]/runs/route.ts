import { z } from 'zod';
import { withTenant } from '@scoutra/db';
import { listRuns } from '@scoutra/platform';
import { actorOf } from '@/server/campaigns';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

export const GET = apiRoute(
  { action: 'campaign:read', params: z.object({ id: z.uuid() }) },
  async ({ params, ctx }) => {
    const db = await appDb();
    const items = await withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, (tx) =>
      listRuns(tx, params.id, actorOf(ctx).ownerOnly),
    );
    return json({ items });
  },
);
