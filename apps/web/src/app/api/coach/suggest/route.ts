import { LOCALE_COOKIE, negotiateLocale } from '@scoutra/i18n';
import { coachInputSchema, coachSuggest } from '@scoutra/platform';
import { appDb } from '@/server/db';
import { apiRoute, json } from '@/server/http';

export const dynamic = 'force-dynamic';

/** Trois cibles proposées (gratuit, sans crédit ni IA). */
export const POST = apiRoute(
  { action: 'campaign:read', body: coachInputSchema, rateLimit: { max: 30, windowMs: 60_000 } },
  async ({ req, body }) => {
    const locale = negotiateLocale(
      req.headers.get('accept-language'),
      req.cookies.get(LOCALE_COOKIE)?.value,
    );
    return json({
      suggestions: await coachSuggest(await appDb(), {
        ...body,
        locale: locale === 'en' ? 'en' : 'fr',
      }),
    });
  },
);
