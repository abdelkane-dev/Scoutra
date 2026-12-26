import { z } from 'zod';
import { startConnect } from '@scoutra/platform';
import { apiRoute, json } from '@/server/http';
import { mailDeps } from '@/server/mail';

export const dynamic = 'force-dynamic';

/** `POST /api/mailboxes/google|microsoft/connect` → URL de consentement du fournisseur. */
export const POST = apiRoute(
  {
    action: 'message:write',
    params: z.object({ id: z.enum(['google', 'microsoft']) }),
    rateLimit: { max: 10, windowMs: 60_000 },
  },
  async ({ params, ctx }) =>
    json(
      await startConnect(await mailDeps(), { orgId: ctx.orgId, userId: ctx.user.id }, params.id),
    ),
);
