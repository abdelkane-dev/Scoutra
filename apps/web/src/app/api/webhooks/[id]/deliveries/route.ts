import { z } from 'zod';
import { withTenant } from '@scoutra/db';
import { listDeliveries } from '@scoutra/platform';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

export const GET = apiRoute(
  { action: 'integration:manage', params: z.object({ id: z.uuid() }) },
  async ({ params, ctx }) => {
    const db = await appDb();
    const items = await withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, (tx) =>
      listDeliveries(tx, params.id),
    );
    return json({ items });
  },
);
