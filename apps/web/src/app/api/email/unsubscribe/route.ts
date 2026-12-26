import { type NextRequest } from 'next/server';
import { readUnsubscribeToken, setPreferences } from '@scoutra/crm';
import { AppError, SlidingWindowLimiter } from '@scoutra/core';
import { withTenant } from '@scoutra/db';
import { cryptoKeys } from '@/server/campaigns';
import { appDb } from '@/server/db';
import { getEnv } from '@/server/env';
import { apiRoute } from '@/server/http';

export const dynamic = 'force-dynamic';

/**
 * Limite PAR ADRESSE IP (un abus ne bloque pas les autres) ; le jeton signé reste la seule
 * autorisation. L'en-tête est celui posé par le reverse proxy de confiance.
 */
const limiter = new SlidingWindowLimiter(30, 60_000);
const clientIp = (req: NextRequest) =>
  req.headers.get(getEnv().SCOUTRA_CLIENT_IP_HEADER)?.split(',').at(-1)?.trim().slice(0, 64) ||
  'inconnue';

function page(body: string): Response {
  return new Response(
    `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Scoutra</title></head><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem">${body}</body></html>`,
    { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } },
  );
}

function target(req: NextRequest) {
  if (!limiter.take(clientIp(req))) throw new AppError('rate_limited');
  const token = req.nextUrl.searchParams.get('token') ?? '';
  const t = token.length <= 200 ? readUnsubscribeToken(token, cryptoKeys().hashKey) : null;
  if (!t) throw new AppError('not_found');
  return { ...t, token };
}

/**
 * Le lien de l'email n'agit PAS tout seul (les analyseurs de messagerie ouvrent les liens) :
 * une page de confirmation, puis un envoi du formulaire (même origine).
 */
export const GET = apiRoute({ public: true }, async ({ req }) => {
  const { token } = target(req);
  // Jeton validé (caractères hexadécimaux, tirets et points) : sans danger dans l'attribut.
  return page(
    `<h1>Emails de notification</h1><p>Ne plus recevoir les emails de Scoutra ? / Stop Scoutra notification emails?</p><form method="post" action="/api/email/unsubscribe?token=${token}"><button type="submit" style="padding:.75rem 1.25rem">Me désinscrire / Unsubscribe</button></form>`,
  );
});

export const POST = apiRoute({ public: true }, async ({ req }) => {
  const { orgId, userId } = target(req);
  const db = await appDb();
  await withTenant(db, { orgId, userId }, (tx) =>
    setPreferences(tx, orgId, userId, { taskDue: false, reply: false, campaignDone: false }),
  );
  return page(
    '<h1>C’est fait</h1><p>Vous ne recevrez plus ces emails. / You will no longer receive these emails.</p>',
  );
});
