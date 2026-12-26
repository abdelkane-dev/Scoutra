import { z } from 'zod';
import { grantOperatorCredits } from '@scoutra/db';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

const body = z
  .object({
    credits: z.int().min(1).max(100_000),
    reason: z.string().trim().min(3).max(500),
    /** Clé d'idempotence fournie par l'interface : un double clic n'octroie qu'une fois. */
    requestId: z.uuid(),
    expiresInDays: z.int().min(1).max(730).default(365),
  })
  .strict();

/** Octroi manuel de crédits (grand livre, motif obligatoire, journalisé des deux côtés). */
export const POST = apiRoute(
  {
    operator: true,
    params: z.object({ id: z.uuid() }),
    body,
    rateLimit: { max: 10, windowMs: 60_000 },
  },
  async ({ params, body, ctx }) => {
    const db = await appDb();
    const out = await grantOperatorCredits(db, {
      operatorId: ctx.user.id,
      orgId: params.id,
      credits: body.credits,
      reason: body.reason,
      requestId: body.requestId,
      expiresAt: new Date(Date.now() + body.expiresInDays * 86_400_000),
    });
    return json(out, { status: out.granted ? 201 : 200 });
  },
);
