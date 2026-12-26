import { z } from 'zod';
import { isoCountrySchema } from '@scoutra/core';
import { topCategories } from '@scoutra/db';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';
import { parseQuery } from '@/server/query';

export const dynamic = 'force-dynamic';

/** Catégories les plus fréquentes d'un pays (liste de suggestions). */
export const GET = apiRoute({ action: 'campaign:read' }, async ({ req }) => {
  const q = parseQuery(req, z.object({ country: isoCountrySchema }).strict());
  return json({ items: await topCategories(await appDb(), q.country, 80) });
});
