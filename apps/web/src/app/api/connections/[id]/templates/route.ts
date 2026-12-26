import { z } from 'zod';
import { listTemplates } from '@scoutra/platform';
import { apiRoute, json } from '@/server/http';
import { hubDeps, tenantOf } from '@/server/hub';

export const dynamic = 'force-dynamic';

const params = z.object({ id: z.uuid() });

/** Modèles WhatsApp approuvés. */
export const GET = apiRoute(
  { action: 'message:write', params, rateLimit: { max: 20, windowMs: 60_000 } },
  async ({ params: p, ctx }) =>
    json({ items: await listTemplates(await hubDeps(), tenantOf(ctx), p.id) }),
);
