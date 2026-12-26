import { z } from 'zod';
import { enrichConnectionSchema, enrichProspect } from '@scoutra/platform';
import { apiRoute, json } from '@/server/http';
import { hubActor, hubDeps } from '@/server/hub';

export const dynamic = 'force-dynamic';

const params = z.object({ id: z.uuid() });

/** Enrichissement avec la clé du client. */
export const POST = apiRoute(
  {
    action: 'contact:write',
    params,
    body: enrichConnectionSchema,
    rateLimit: { max: 30, windowMs: 60_000 },
  },
  async ({ params: p, body, ctx }) =>
    json(await enrichProspect(await hubDeps(), hubActor(ctx), p.id, body)),
);
