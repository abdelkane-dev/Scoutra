import { z } from 'zod';
import { AppError, isoCountrySchema } from '@scoutra/core';
import { withTenant } from '@scoutra/db';
import { indexQuerySchema, previewIndex, withIndexSlot } from '@scoutra/platform';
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
  const out = await withIndexSlot(ctx.orgId, () =>
    withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, (tx) =>
      previewIndex(db, tx, cryptoKeys().hashKey, query),
    ),
  );
  return json(out);
});

/**
 * Même aperçu à partir d'une cible proposée par le coach (`{ "target": {…} | null }`) ; sans
 * cible, le premier pays et la ville donnés.
 */
export const POST = apiRoute(
  {
    action: 'campaign:read',
    body: z
      .object({
        target: indexQuerySchema.nullish(),
        countries: z.array(isoCountrySchema).max(10).optional(),
        city: z.string().trim().max(100).optional(),
        limit: z.int().min(1).max(20).default(20),
      })
      .strict(),
    rateLimit: limit,
  },
  async ({ body, ctx }) => {
    const query = indexQuerySchema.safeParse(
      body.target ?? {
        country: body.countries?.[0] ?? ctx.org.countryCode,
        ...(body.city && body.city.length >= 2 ? { city: body.city } : {}),
      },
    );
    if (!query.success) throw new AppError('invalid_input', 'cible');
    const db = await appDb();
    const out = await withIndexSlot(ctx.orgId, () =>
      withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, (tx) =>
        previewIndex(db, tx, cryptoKeys().hashKey, query.data, body.limit),
      ),
    );
    return json(out);
  },
);
