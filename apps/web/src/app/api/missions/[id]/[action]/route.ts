import { z } from 'zod';
import { missionAction } from '@scoutra/platform';
import { actorOf } from '@/server/campaigns';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';
import { getBoss } from '@/server/queue';

export const dynamic = 'force-dynamic';

/** run | pause | resume | stop. */
export const POST = apiRoute(
  {
    action: 'campaign:write',
    params: z.object({ id: z.uuid(), action: z.enum(['run', 'pause', 'resume', 'stop']) }),
    rateLimit: { max: 30, windowMs: 60_000 },
  },
  async ({ params, ctx }) =>
    json(
      await missionAction(
        await appDb(),
        getBoss,
        { orgId: ctx.orgId, userId: ctx.user.id },
        params.id,
        actorOf(ctx).ownerOnly,
        params.action,
      ),
    ),
);
