import { z } from 'zod';
import { withTenant } from '@scoutra/db';
import { revokeToken } from '@scoutra/platform';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

export const DELETE = apiRoute(
  { action: 'apikey:manage', params: z.object({ id: z.uuid() }) },
  async ({ params, ctx }) => {
    const db = await appDb();
    const t = { orgId: ctx.orgId, userId: ctx.user.id };
    await withTenant(db, t, (tx) => revokeToken(tx, t, params.id));
    return json({ id: params.id, revoked: true });
  },
);
