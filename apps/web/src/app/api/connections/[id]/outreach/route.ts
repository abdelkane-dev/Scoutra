import { z } from 'zod';
import { outreachInputSchema, pushToOutreach } from '@scoutra/platform';
import { apiRoute, json } from '@/server/http';
import { hubActor, hubDeps } from '@/server/hub';

export const dynamic = 'force-dynamic';

const params = z.object({ id: z.uuid() });

/** Ajout VALIDÉ de prospects à une campagne de l’outil du client (garde-fou pays). */
export const POST = apiRoute(
  {
    action: 'prospect:export',
    params,
    body: outreachInputSchema,
    rateLimit: { max: 10, windowMs: 60_000 },
  },
  async ({ params: p, body, ctx }) =>
    json(await pushToOutreach(await hubDeps(), hubActor(ctx), p.id, body)),
);
