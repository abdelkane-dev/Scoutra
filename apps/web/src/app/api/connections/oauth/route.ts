import { oauthStartSchema, startConnectorOAuth } from '@scoutra/platform';
import { apiRoute, json } from '@/server/http';
import { hubDeps, tenantOf } from '@/server/hub';

export const dynamic = 'force-dynamic';

/** URL de consentement du fournisseur (état à usage unique et PKCE). */
export const POST = apiRoute(
  {
    action: 'integration:manage',
    body: oauthStartSchema,
    rateLimit: { max: 10, windowMs: 60_000 },
  },
  async ({ body, ctx }) =>
    json(await startConnectorOAuth(await hubDeps(), tenantOf(ctx), body.connector)),
);
