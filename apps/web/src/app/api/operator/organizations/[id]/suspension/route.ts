import { z } from 'zod';
import { AppError } from '@scoutra/core';
import { operatorSetSuspension } from '@scoutra/db';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

const body = z
  .object({ suspended: z.boolean(), reason: z.string().trim().min(3).max(500) })
  .strict();

/** Suspension ou réactivation (motif obligatoire) ; les campagnes en cours sont mises en pause. */
export const POST = apiRoute(
  {
    operator: true,
    params: z.object({ id: z.uuid() }),
    body,
    rateLimit: { max: 10, windowMs: 60_000 },
  },
  async ({ params, body, ctx }) => {
    const db = await appDb();
    const r = await operatorSetSuspension(db, ctx.user.id, params.id, body.suspended, body.reason);
    if (r === 'not_found') throw new AppError('not_found');
    if (r === 'own_organization') throw new AppError('conflict', 'organisation de l’opérateur');
    return json({
      id: params.id,
      status: body.suspended ? 'suspended' : 'active',
      changed: r === 'ok',
    });
  },
);
