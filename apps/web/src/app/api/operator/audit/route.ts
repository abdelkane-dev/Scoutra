import { z } from 'zod';
import { operatorAudit, operatorRecord } from '@scoutra/db';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';
import { parseQuery } from '@/server/query';

export const dynamic = 'force-dynamic';

const query = z
  .object({
    before: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

/** Journal des actions opérateur, du plus récent au plus ancien. */
export const GET = apiRoute({ operator: true }, async ({ req, ctx }) => {
  const q = parseQuery(req, query);
  const db = await appDb();
  const items = await operatorAudit(db, ctx.user.id, q);
  await operatorRecord(db, ctx.user.id, 'audit.viewed', null);
  return json({ items, nextBefore: items.length === q.limit ? items.at(-1)!.id : null });
});
