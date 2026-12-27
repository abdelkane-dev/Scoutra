import { type NextRequest } from 'next/server';
import { SlidingWindowLimiter } from '@scoutra/core';
import { handleInbound, readHookToken } from '@scoutra/platform';
import { cryptoKeys } from '@/server/campaigns';
import { getEnv } from '@/server/env';
import { readBounded } from '@/server/http';
import { hubDeps } from '@/server/hub';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MAX_BODY = 256 * 1024;
const limiter = new SlidingWindowLimiter(600, 60_000);
const invalid = new SlidingWindowLimiter(30, 60_000);
type Context = { params: Promise<{ token: string }> };

/**
 * Webhooks entrants des connecteurs (Calendly, Cal.com, WhatsApp). Hors `apiRoute` : appelés par
 * les fournisseurs, sans session ni en-tête Origin. Autorisation : jeton signé dans l'adresse ET
 * signature du message.
 */
async function handle(req: NextRequest, context: Context, method: 'GET' | 'POST') {
  const { token } = await context.params;
  const text = (status: number, body: string) =>
    new Response(body, {
      status,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
    });
  // Jeton vérifié AVANT de lire le corps : limite par connexion, sinon par adresse appelante.
  const known = readHookToken(cryptoKeys().hashKey, token);
  if (!known) {
    const ip =
      req.headers.get(getEnv().SCOUTRA_CLIENT_IP_HEADER)?.split(',').at(-1)?.trim().slice(0, 64) ||
      'inconnue';
    return invalid.take(ip) ? text(404, 'not_found') : text(429, 'rate_limited');
  }
  if (!limiter.take(known.connectionId)) return text(429, 'rate_limited');
  let body = '';
  if (method === 'POST') {
    try {
      body = await readBounded(req, MAX_BODY);
    } catch {
      return text(413, 'too_large');
    }
  }
  try {
    const r = await handleInbound(await hubDeps(), token, {
      method,
      headers: Object.fromEntries(req.headers),
      query: Object.fromEntries(req.nextUrl.searchParams),
      body,
    });
    return text(r.status, r.text);
  } catch {
    console.error('[connecteur] échec du traitement d’un webhook entrant');
    return text(500, 'internal');
  }
}

export const GET = (req: NextRequest, context: Context) => handle(req, context, 'GET');
export const POST = (req: NextRequest, context: Context) => handle(req, context, 'POST');
