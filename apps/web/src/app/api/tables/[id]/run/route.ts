import { z } from 'zod';
import { runColumn, runInputSchema } from '@scoutra/platform';
import { actorOf } from '@/server/campaigns';
import { appDb } from '@/server/db';
import { getEnv } from '@/server/env';
import { apiRoute, json } from '@/server/http';
import { getBoss } from '@/server/queue';

export const dynamic = 'force-dynamic';

export const POST = apiRoute(
  {
    action: 'prospect:write',
    params: z.object({ id: z.uuid() }),
    body: runInputSchema,
    rateLimit: { max: 20, windowMs: 60_000 },
  },
  async ({ params, body, ctx }) =>
    json(
      await runColumn(
        await appDb(),
        getBoss,
        {
          orgId: ctx.orgId,
          userId: ctx.user.id,
          mode: getEnv().SCOUTRA_MODE,
          ownerOnly: actorOf(ctx).ownerOnly,
        },
        params.id,
        body,
      ),
      { status: 202 },
    ),
);
