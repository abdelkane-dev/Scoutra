import { z } from 'zod';
import { withTenant } from '@scoutra/db';
import { LOCALE_COOKIE, negotiateLocale } from '@scoutra/i18n';
import { todayQueue } from '@scoutra/platform';
import { actorOf } from '@/server/campaigns';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';
import { parseQuery } from '@/server/query';

export const dynamic = 'force-dynamic';

/** Qui contacter aujourd'hui, pourquoi, dans quel ordre. */
export const GET = apiRoute({ action: 'prospect:read' }, async ({ req, ctx }) => {
  const q = parseQuery(
    req,
    z.object({ limit: z.coerce.number().int().min(1).max(50).default(20) }).strict(),
  );
  const locale = negotiateLocale(
    req.headers.get('accept-language'),
    req.cookies.get(LOCALE_COOKIE)?.value,
  );
  const db = await appDb();
  return json(
    await withTenant(db, { orgId: ctx.orgId, userId: ctx.user.id }, (tx) =>
      todayQueue(tx, actorOf(ctx), { locale: locale === 'en' ? 'en' : 'fr', limit: q.limit }),
    ),
  );
});
