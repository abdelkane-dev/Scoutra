import { connect, connectInputSchema } from '@scoutra/platform';
import { apiRoute, json } from '@/server/http';
import { hubDeps, tenantOf } from '@/server/hub';

export const dynamic = 'force-dynamic';

/** Connexion par clé ou webhook : essayée chez le fournisseur avant d'être enregistrée. */
export const POST = apiRoute(
  {
    action: 'integration:manage',
    body: connectInputSchema,
    rateLimit: { max: 10, windowMs: 60_000 },
  },
  async ({ body, ctx }) =>
    json(await connect(await hubDeps(), tenantOf(ctx), body), { status: 201 }),
);
