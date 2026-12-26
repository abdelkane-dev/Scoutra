import { countIndex, indexQuerySchema } from '@scoutra/platform';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';
import { parseQuery } from '@/server/query';

export const dynamic = 'force-dynamic';

/** Comptage instantané pendant la saisie (borné à 10 000 : `capped`). */
export const GET = apiRoute(
  { action: 'campaign:read', rateLimit: { max: 240, windowMs: 60_000 } },
  async ({ req }) => json(await countIndex(await appDb(), parseQuery(req, indexQuerySchema))),
);
