import { z } from 'zod';
import { requestSync, syncInputSchema } from '@scoutra/platform';
import { apiRoute, json } from '@/server/http';
import { hubDeps, tenantOf } from '@/server/hub';

export const dynamic = 'force-dynamic';

const params = z.object({ id: z.uuid() });

/** Envoi (`push`) ou lecture (`pull`), exécuté par le worker. */
export const POST = apiRoute(
  {
    action: 'prospect:export',
    params,
    body: syncInputSchema,
    rateLimit: { max: 10, windowMs: 60_000 },
  },
  async ({ params: p, body, ctx }) =>
    json(await requestSync(await hubDeps(), tenantOf(ctx), p.id, body), { status: 202 }),
);
