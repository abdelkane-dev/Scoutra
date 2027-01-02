import { operatorQuality, operatorRecord } from '@scoutra/db';
import { accuracy } from '@scoutra/crm';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

/** Qualité des données de la plateforme, agrégée par pays. */
export const GET = apiRoute(
  { operator: true, rateLimit: { max: 30, windowMs: 60_000 } },
  async ({ ctx }) => {
    const db = await appDb();
    await operatorRecord(db, ctx.user.id, 'quality.viewed', null);
    const rows = await operatorQuality(db, ctx.user.id);
    return json({
      countries: rows.map(({ judged, correct, ...r }) => ({
        ...r,
        accuracy: accuracy(Number(correct), Number(judged)),
      })),
    });
  },
);
