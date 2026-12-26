import { withTenant } from '@scoutra/db';
import { createToken, listTokens, tokenInputSchema } from '@scoutra/platform';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

export const GET = apiRoute({ action: 'apikey:manage' }, async ({ ctx }) => {
  const db = await appDb();
  const items = await withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, listTokens);
  return json({ items });
});

/** Nouvelle clé : `secret` n'est renvoyé qu'ici, une seule fois. */
export const POST = apiRoute(
  { action: 'apikey:manage', body: tokenInputSchema, rateLimit: { max: 10, windowMs: 60_000 } },
  async ({ body, ctx }) => {
    const db = await appDb();
    const t = { orgId: ctx.orgId, userId: ctx.user.id };
    return json(await withTenant(db, t, (tx) => createToken(tx, t, body)), { status: 201 });
  },
);
