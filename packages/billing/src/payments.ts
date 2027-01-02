import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { PlanCode, PackConfig } from './plans';

/**
 * Interface de paiement ABSTRAITE : abonnements, packs, webhooks signés et idempotents. Les
 * adaptateurs (`./providers`) traduisent les événements du prestataire vers `BillingEvent`.
 */
const base = {
  eventId: z.string().min(4).max(200),
  /** Date de l'événement chez le prestataire : sert à l'ordre (constat 9). */
  occurredAt: z.iso.datetime(),
  organizationId: z.uuid(),
};
const paidPlan = z.enum(['research', 'pipeline', 'api_scale', 'api_volume']);
const seats = z.int().min(1).max(500);
const providerRef = z.string().max(200);

export const billingEventSchema = z.discriminatedUnion('type', [
  z.object({
    ...base,
    type: z.literal('subscription.activated'),
    plan: paidPlan,
    seats,
    periodStart: z.iso.datetime(),
    periodEnd: z.iso.datetime(),
    providerRef,
    /** Origine de l'abonnement ; `manual` : attribué par l'opérateur (virement, facture). */
    provider: z.string().min(1).max(30).optional(),
    /** Fin de l'engagement payé ; les périodes mensuelles s'enchaînent jusque-là. */
    contractEnd: z.iso.datetime().optional(),
  }),
  z.object({
    ...base,
    type: z.literal('subscription.renewed'),
    periodStart: z.iso.datetime(),
    periodEnd: z.iso.datetime(),
    /** Fourni par le prestataire : un événement d'un autre abonnement est ignoré. */
    providerRef: providerRef.optional(),
    plan: paidPlan.optional(),
    seats: seats.optional(),
  }),
  z.object({
    /** Changement d'offre ou de sièges en cours de période. */
    ...base,
    type: z.literal('subscription.plan_changed'),
    plan: paidPlan,
    seats,
    periodStart: z.iso.datetime(),
    periodEnd: z.iso.datetime(),
    providerRef,
  }),
  z.object({
    /** Impayé, délai de grâce ouvert : l'accès est conservé. */
    ...base,
    type: z.literal('subscription.past_due'),
    providerRef: providerRef.optional(),
  }),
  z.object({
    /** Impayé après la grâce, ou pause : retour à l'offre gratuite jusqu'à régularisation. */
    ...base,
    type: z.literal('subscription.on_hold'),
    providerRef: providerRef.optional(),
  }),
  z.object({
    ...base,
    type: z.literal('subscription.canceled'),
    providerRef: providerRef.optional(),
  }),
  z.object({
    /** Engagement prolongé (renouvellement) ou raccourci (résiliation à l'échéance). */
    ...base,
    type: z.literal('subscription.contract_changed'),
    contractEnd: z.iso.datetime(),
    providerRef: providerRef.optional(),
  }),
  z.object({
    ...base,
    type: z.literal('pack.purchased'),
    pack: z.enum(['pack_500', 'pack_2500', 'pack_10000']),
    quantity: z.int().min(1).max(100).optional(),
    /** Référence du paiement : permet de reprendre les crédits en cas de remboursement. */
    paymentRef: providerRef.optional(),
  }),
  z.object({
    /** Remboursement intégral ou litige sur un paiement. */
    ...base,
    type: z.literal('payment.reversed'),
    state: z.enum(['refunded', 'dispute_opened', 'dispute_won', 'dispute_lost']),
    target: z.enum(['pack', 'subscription']),
    paymentRef: providerRef.min(1),
    paidAt: z.iso.datetime().optional(),
  }),
]);
export type BillingEvent = z.infer<typeof billingEventSchema>;

export interface CheckoutRequest {
  organizationId: string;
  item:
    { kind: 'plan'; plan: PlanCode; seats: number } | { kind: 'pack'; pack: PackConfig['code'] };
  successUrl: string;
  cancelUrl: string;
  customer?: { email: string; name: string };
}

export interface PaymentProvider {
  readonly code: string;
  createCheckout(req: CheckoutRequest): Promise<{ url: string }>;
  /** Change l'offre d'un abonnement en cours (prorata calculé par le prestataire). */
  changePlan?(providerRef: string, item: { plan: PlanCode; seats: number }): Promise<void>;
  /** Lien vers le portail client du prestataire (moyen de paiement, factures, résiliation). */
  createPortal?(providerRef: string, returnUrl: string): Promise<{ url: string }>;
  /** Vérifie la signature et traduit l'événement du prestataire ; null si ignoré. */
  parseWebhook(rawBody: string, headers: Headers): Promise<BillingEvent | null>;
  /** Moyen de paiement (masqué) et factures de l'organisation, lus chez le prestataire. */
  getCustomerOverview?(organizationId: string): Promise<CustomerOverview>;
}

export interface CustomerOverview {
  paymentMethod: { brand: string; last4: string; expMonth: number; expYear: number } | null;
  invoices: {
    id: string;
    date: string;
    amountUsd: number;
    status: 'paid' | 'open' | 'void';
    url?: string;
  }[];
}

/**
 * Vérification générique d'une signature HMAC-SHA256 horodatée (`t=<unix>,v1=<hex>` sur
 * `${t}.${body}`), comparaison à temps constant, fenêtre anti-rejeu. Les adaptateurs de
 * prestataire s'appuient dessus ou sur leur propre SDK.
 */
export function verifySignedPayload(
  rawBody: string,
  header: string | null,
  secret: string,
  opts: { toleranceSec?: number; now?: number } = {},
): boolean {
  if (!header || secret.length < 16) return false;
  const parts = Object.fromEntries(
    header.split(',').map((kv) => {
      const [k, ...v] = kv.trim().split('=');
      return [k, v.join('=')];
    }),
  ) as Record<string, string | undefined>;
  const t = Number(parts.t);
  const sig = parts.v1;
  if (!Number.isInteger(t) || !sig || !/^[0-9a-f]{64}$/.test(sig)) return false;
  const now = opts.now ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - t) > (opts.toleranceSec ?? 300)) return false;
  const expected = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest();
  const got = Buffer.from(sig, 'hex');
  return got.length === expected.length && timingSafeEqual(got, expected);
}

/** Signature absente, fausse ou trop ancienne : à refuser sans nouvel essai. */
export class InvalidSignatureError extends Error {
  constructor() {
    super('signature de webhook invalide');
    this.name = 'InvalidSignatureError';
  }
}

/** Clé d'un secret « Standard Webhooks » (`whsec_<base64>`). */
export function standardWebhookKey(secret: string): Buffer {
  return Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
}

/**
 * Vérification « Standard Webhooks » (en-têtes webhook-id, webhook-timestamp,
 * webhook-signature) : HMAC-SHA256 en base64 de `${id}.${timestamp}.${corps}`, une des
 * signatures `v1,…` doit correspondre (comparaison à temps constant), horloge à ±5 min. Le
 * rejeu dans la fenêtre est refusé ensuite par `billing_events` (identifiant d'événement).
 */
export function verifyStandardWebhook(
  rawBody: string,
  headers: Headers,
  secret: string,
  opts: { toleranceSec?: number; now?: number } = {},
): { id: string } {
  const id = headers.get('webhook-id') ?? '';
  const ts = headers.get('webhook-timestamp') ?? '';
  const signatures = headers.get('webhook-signature') ?? '';
  const key = standardWebhookKey(secret);
  const t = Number(ts);
  const now = opts.now ?? Math.floor(Date.now() / 1000);
  if (
    key.length < 16 ||
    !/^[\w.-]{4,150}$/.test(id) ||
    !/^\d{1,12}$/.test(ts) ||
    Math.abs(now - t) > (opts.toleranceSec ?? 300)
  )
    throw new InvalidSignatureError();
  const expected = createHmac('sha256', key).update(`${id}.${ts}.${rawBody}`).digest();
  const ok = signatures
    .split(' ')
    .slice(0, 10)
    .some((part) => {
      const [version, value] = part.split(',');
      if (version !== 'v1' || !value) return false;
      const got = Buffer.from(value, 'base64');
      return got.length === expected.length && timingSafeEqual(got, expected);
    });
  if (!ok) throw new InvalidSignatureError();
  return { id };
}
