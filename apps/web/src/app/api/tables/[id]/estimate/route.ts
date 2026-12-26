import { z } from 'zod';
import { withTenant } from '@scoutra/db';
import { estimateColumn } from '@scoutra/platform';
import { actorOf } from '@/server/campaigns';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

export const POST = apiRoute(
  {
    action: 'prospect:read',
    params: z.object({ id: z.uuid() }),
    body: z.object({ columnId: z.uuid() }).strict(),
  },
  async ({ body, ctx }) => {
    const db = await appDb();
    return json(
      await withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, (tx) =>
        estimateColumn(tx, body.columnId, actorOf(ctx).ownerOnly),
      ),
    );
  },
);
