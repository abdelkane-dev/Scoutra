import { operatorHealth, operatorRecord } from '@scoutra/db';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

/** Santé de la plateforme : file, erreurs récentes, connecteurs, coûts IA. */
export const GET = apiRoute(
  { operator: true, rateLimit: { max: 30, windowMs: 60_000 } },
  async ({ ctx }) => {
    const db = await appDb();
    await operatorRecord(db, ctx.user.id, 'health.viewed', null);
    return json(await operatorHealth(db, ctx.user.id));
  },
);
