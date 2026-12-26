import { z } from 'zod';
import { disconnectMailbox } from '@scoutra/platform';
import { apiRoute, json } from '@/server/http';
import { mailDeps } from '@/server/mail';

export const dynamic = 'force-dynamic';

export const DELETE = apiRoute(
  { action: 'message:write', params: z.object({ id: z.uuid() }) },
  async ({ params, ctx }) => {
    await disconnectMailbox(await mailDeps(), { orgId: ctx.orgId, userId: ctx.user.id }, params.id);
    return json({ id: params.id, deleted: true });
  },
);
