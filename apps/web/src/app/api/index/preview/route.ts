import { z } from 'zod';
import { withTenant } from '@scoutra/db';
import { indexQuerySchema, previewIndex } from '@scoutra/platform';
import { cryptoKeys } from '@/server/campaigns';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';
import { parseQuery } from '@/server/query';

export const dynamic = 'force-dynamic';

const limit = { max: 60, windowMs: 60_000 };

/** Aperçu gratuit de l'index (coordonnées masquées), filtres en paramètres d'URL. */
export const GET = apiRoute({ action: 'campaign:read', rateLimit: limit }, async ({ req, ctx }) => {
  const query = parseQuery(req, indexQuerySchema);
  const db = await appDb();
  const out = await withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, (tx) =>
    previewIndex(db, tx, cryptoKeys().hashKey, query),
  );
  return json(out);
});

/** Même aperçu à partir d'une cible proposée par le coach (`{ "target": { … } }`). */
export const POST = apiRoute(
  {
    action: 'campaign:read',
    body: z.object({ target: indexQuerySchema }).strict(),
    rateLimit: limit,
  },
  async ({ body, ctx }) => {
    const db = await appDb();
    const out = await withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, (tx) =>
      previewIndex(db, tx, cryptoKeys().hashKey, body.target),
    );
    return json(out);
  },
);
