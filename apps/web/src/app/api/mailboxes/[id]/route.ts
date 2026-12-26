import { z } from 'zod';
import { withTenant } from '@scoutra/db';
import { deleteMailbox } from '@scoutra/platform';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

export const DELETE = apiRoute(
  { action: 'message:write', params: z.object({ id: z.uuid() }) },
  async ({ params, ctx }) => {
    const db = await appDb();
    const t = { orgId: ctx.orgId, userId: ctx.user.id };
    await withTenant(db, t, (tx) => deleteMailbox(tx, t, params.id));
    return json({ id: params.id, deleted: true });
  },
);
