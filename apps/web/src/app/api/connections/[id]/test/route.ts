import { z } from 'zod';
import { testConnection } from '@scoutra/platform';
import { apiRoute, json } from '@/server/http';
import { hubDeps, tenantOf } from '@/server/hub';

export const dynamic = 'force-dynamic';

const params = z.object({ id: z.uuid() });

/** Essai de la connexion chez le fournisseur. */
export const POST = apiRoute(
  {
    action: 'integration:manage',
    params,

    rateLimit: { max: 10, windowMs: 60_000 },
  },
  async ({ params: p, ctx }) => json(await testConnection(await hubDeps(), tenantOf(ctx), p.id)),
);
