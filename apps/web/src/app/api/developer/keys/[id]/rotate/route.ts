import { z } from 'zod';
import { withTenant } from '@scoutra/db';
import { rotateToken } from '@scoutra/platform';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

export const POST = apiRoute(
  { action: 'apikey:manage', params: z.object({ id: z.uuid() }) },
  async ({ params, ctx }) => {
    const db = await appDb();
    const t = { orgId: ctx.orgId, userId: ctx.user.id };
    return json(await withTenant(db, t, (tx) => rotateToken(tx, t, params.id)));
  },
);
