import { z } from 'zod';
import { withTenant } from '@scoutra/db';
import { addColumn, columnInputSchema } from '@scoutra/platform';
import { actorOf } from '@/server/campaigns';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

export const POST = apiRoute(
  { action: 'prospect:write', params: z.object({ id: z.uuid() }), body: columnInputSchema },
  async ({ params, body, ctx }) => {
    const db = await appDb();
    const t = { orgId: ctx.orgId, userId: ctx.user.id };
    const column = await withTenant(db, t, (tx) =>
      addColumn(tx, { ...t, ownerOnly: actorOf(ctx).ownerOnly }, params.id, body),
    );
    return json(column, { status: 201 });
  },
);
