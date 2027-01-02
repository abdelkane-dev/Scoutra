import { NextResponse, type NextRequest } from 'next/server';
import { InvalidSignatureError } from '@scoutra/billing';
import { applyBillingEvent } from '@scoutra/queue';
import { appDb } from '@/server/db';
import { readBounded } from '@/server/http';
import { getPaymentProvider } from '@/server/payments';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MAX_BODY = 64 * 1024;
const reply = (status: number, body: unknown) =>
  NextResponse.json(body, { status, headers: { 'cache-control': 'no-store' } });

/**
 * Webhook du prestataire de paiement. Public par nature (appelé par le prestataire, sans session
 * ni en-tête Origin) : l'authenticité repose UNIQUEMENT sur la signature vérifiée par
 * l'adaptateur ; l'application est idempotente (rejeu sans double crédit).
 */
export async function POST(req: NextRequest) {
  const provider = getPaymentProvider();
  if (!provider) return reply(404, { error: { code: 'not_found' } });
  let raw: string;
  try {
    raw = await readBounded(req, MAX_BODY);
  } catch {
    return reply(413, { error: { code: 'invalid_input' } });
  }
  let event;
  try {
    event = await provider.parseWebhook(raw, req.headers);
  } catch (e) {
    if (e instanceof InvalidSignatureError)
      return reply(400, { error: { code: 'invalid_signature' } });
    // Contenu inattendu ou prestataire injoignable : 500, le prestataire réessaiera.
    console.error('[billing] événement de paiement illisible pour le moment');
    return reply(500, { error: { code: 'internal' } });
  }
  if (!event) return reply(200, { received: true, ignored: true });
  try {
    const r = await applyBillingEvent(await appDb(), event);
    return reply(200, { received: true, result: r });
  } catch {
    console.error('[billing] échec du traitement d’un événement de paiement');
    return reply(500, { error: { code: 'internal' } });
  }
}
