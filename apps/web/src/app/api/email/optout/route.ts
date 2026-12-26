import { type NextRequest } from 'next/server';
import { SlidingWindowLimiter } from '@scoutra/core';
import { applyOptOut, optOutToken, readOptOutToken } from '@scoutra/platform';
import { cryptoKeys } from '@/server/campaigns';
import { appDb } from '@/server/db';
import { getEnv } from '@/server/env';

export const dynamic = 'force-dynamic';

/**
 * Désinscription d'un DESTINATAIRE (lien et en-tête List-Unsubscribe). Route volontairement hors
 * `apiRoute` : le POST « en un clic » (RFC 8058) vient du serveur de messagerie, sans en-tête
 * Origin. Seule autorisation : le jeton signé ; limite par adresse IP.
 */
const limiter = new SlidingWindowLimiter(30, 60_000);

function page(body: string, status = 200): Response {
  return new Response(
    `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Désinscription</title></head><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem">${body}</body></html>`,
    {
      status,
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
    },
  );
}

/**
 * Un jeton valide passe toujours (des serveurs de messagerie partagent leur adresse : aucune
 * opposition ne doit être perdue) ; seuls les jetons INVALIDES sont limités par adresse (B9).
 */
function target(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('token') ?? '';
  const t = token.length <= 300 ? readOptOutToken(cryptoKeys().hashKey, token) : null;
  return t;
}

function invalid(req: NextRequest) {
  const ip =
    req.headers.get(getEnv().SCOUTRA_CLIENT_IP_HEADER)?.split(',').at(-1)?.trim().slice(0, 64) ||
    'inconnue';
  if (!limiter.take(ip)) {
    const res = page('<h1>Trop de requêtes / Too many requests</h1>', 429);
    res.headers.set('retry-after', '60');
    return res;
  }
  return page('<h1>Lien invalide / Invalid link</h1>', 404);
}

/** Le lien n'agit pas tout seul : page de confirmation. */
export function GET(req: NextRequest) {
  const t = target(req);
  if (!t) return invalid(req);
  // Jeton RECONSTRUIT à partir des valeurs vérifiées : la chaîne reçue n'est jamais réfléchie.
  const token = optOutToken(cryptoKeys().hashKey, t.orgId, t.valueHash);
  return page(
    `<h1>Ne plus être contacté / Unsubscribe</h1><form method="post" action="/api/email/optout?token=${token}"><button type="submit" style="padding:.75rem 1.25rem">Confirmer / Confirm</button></form>`,
  );
}

export async function POST(req: NextRequest) {
  const t = target(req);
  if (!t) return invalid(req);
  await applyOptOut(await appDb(), t);
  return page(
    '<h1>C’est fait</h1><p>Vous ne serez plus contacté. / You will not be contacted again.</p>',
  );
}
