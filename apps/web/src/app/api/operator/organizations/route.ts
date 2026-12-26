import { z } from 'zod';
import { operatorOrganizations, operatorRecord } from '@scoutra/db';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';
import { parseQuery } from '@/server/query';

export const dynamic = 'force-dynamic';

const query = z
  .object({
    q: z.string().trim().min(1).max(100).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    offset: z.coerce.number().int().min(0).max(100_000).default(0),
  })
  .strict();

/** Liste paginée des organisations (usage et coût réel sur 30 jours). Consultation journalisée. */
export const GET = apiRoute({ operator: true }, async ({ req, ctx }) => {
  const q = parseQuery(req, query);
  const db = await appDb();
  await operatorRecord(db, ctx.user.id, 'organizations.listed', null, {
    offset: q.offset,
    searched: !!q.q,
  });
  const { total, items } = await operatorOrganizations(db, ctx.user.id, q);
  const next = q.offset + items.length;
  return json({ items, total, nextOffset: next < total ? next : null });
});
