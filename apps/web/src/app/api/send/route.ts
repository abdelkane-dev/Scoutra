import { sendEmail, sendInputSchema } from '@scoutra/platform';
import { actorOf } from '@/server/campaigns';
import { apiRoute, json } from '@/server/http';
import { mailDeps } from '@/server/mail';

export const dynamic = 'force-dynamic';

/** UN message validé par l'utilisateur, à un destinataire, depuis sa boîte. */
export const POST = apiRoute(
  { action: 'message:write', body: sendInputSchema, rateLimit: { max: 10, windowMs: 60_000 } },
  async ({ body, ctx }) => json(await sendEmail(await mailDeps(), actorOf(ctx), body)),
);
