import { z } from 'zod';
import { sendWhatsApp, whatsappInputSchema } from '@scoutra/platform';
import { apiRoute, json } from '@/server/http';
import { hubActor, hubDeps } from '@/server/hub';

export const dynamic = 'force-dynamic';

const params = z.object({ id: z.uuid() });

/** Un modèle approuvé, à un destinataire ayant consenti. */
export const POST = apiRoute(
  {
    action: 'message:write',
    params,
    body: whatsappInputSchema,
    rateLimit: { max: 20, windowMs: 60_000 },
  },
  async ({ params: p, body, ctx }) =>
    json(await sendWhatsApp(await hubDeps(), hubActor(ctx), p.id, body)),
);
