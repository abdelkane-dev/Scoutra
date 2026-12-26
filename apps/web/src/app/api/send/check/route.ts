import { z } from 'zod';
import { checkSend } from '@scoutra/platform';
import { actorOf } from '@/server/campaigns';
import { apiRoute, json } from '@/server/http';
import { mailDeps } from '@/server/mail';

export const dynamic = 'force-dynamic';

export const POST = apiRoute(
  {
    action: 'message:write',
    body: z.object({ prospectId: z.uuid(), channel: z.literal('email') }).strict(),
  },
  async ({ body, ctx }) => json(await checkSend(await mailDeps(), actorOf(ctx), body.prospectId)),
);
