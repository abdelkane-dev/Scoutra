import { createHmac, timingSafeEqual } from 'node:crypto';
import { safeFetch } from '@scoutra/core';
import { z } from 'zod';
import {
  billingEventSchema,
  standardWebhookKey,
  verifyStandardWebhook,
  type BillingEvent,
  type CheckoutRequest,
  type PaymentProvider,
} from '../payments';
import { PACKS, PLANS, type PackConfig, type PlanCode } from '../plans';

/**
 * Adaptateur Dodo Payments (merchant of record) : paiement hébergé, changement d'offre, portail
 * client et webhooks « Standard Webhooks ». Aucun secret ni donnée de carte n'est stocké.
 * API : https://docs.dodopayments.com (consultée le 2 janvier 2027).
 */
export type PaidPlan = Exclude<PlanCode, 'free'>;

export interface DodoConfig {
  apiKey: string;
  webhookKey: string;
  environment: 'test' | 'live';
  products: {
    plans: Partial<Record<PaidPlan, string>>;
    packs: Partial<Record<PackConfig['code'], string>>;
    seatAddons: Partial<Record<PaidPlan, string>>;
  };
}

type Fetch = typeof safeFetch;

/** Événements refusés sans erreur (produit inconnu, type non géré) : tracés, pas rejoués. */
function ignore(reason: string): null {
  console.warn(`[dodo] événement ignoré : ${reason}`);
  return null;
}

const envelope = z.object({
  type: z.string().max(100),
  timestamp: z.string().max(40),
  data: z.record(z.string(), z.unknown()),
});
const metadata = z.object({ organization_id: z.uuid(), organization_sig: z.string().max(100) });
const subscriptionData = z.object({
  subscription_id: z.string().min(1).max(200),
  product_id: z.string().max(200),
  previous_billing_date: z.string().max(40),
  next_billing_date: z.string().max(40),
  addons: z.array(z.object({ addon_id: z.string(), quantity: z.int().min(0).max(500) })).nullish(),
  metadata: z.unknown(),
});
const paymentData = z.object({
  payment_id: z.string().min(1).max(200),
  subscription_id: z.string().max(200).nullish(),
  product_cart: z
    .array(z.object({ product_id: z.string(), quantity: z.int().min(1).max(100) }))
    .nullish(),
  created_at: z.string().max(40).nullish(),
  metadata: z.unknown(),
});

const iso = (value: string) => new Date(value).toISOString();

export class DodoProvider implements PaymentProvider {
  readonly code = 'dodo';

  constructor(
    private readonly config: DodoConfig,
    private readonly http: Fetch = safeFetch,
  ) {}

  private get baseUrl() {
    return `https://${this.config.environment}.dodopayments.com`;
  }

  private async api(method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> {
    const res = await this.http(`${this.baseUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.config.apiKey}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      maxRedirects: 0,
      maxBytes: 512 * 1024,
      totalTimeoutMs: 20_000,
    });
    // Jamais le corps de la réponse dans l'erreur : il peut contenir des données de paiement.
    if (res.status < 200 || res.status >= 300) throw new Error(`Dodo Payments : ${res.status}`);
    const text = res.body.toString('utf8');
    return text ? JSON.parse(text) : {};
  }

  /** L'identifiant d'organisation des métadonnées est signé : un acheteur ne peut le choisir. */
  private sign(organizationId: string): string {
    return createHmac('sha256', standardWebhookKey(this.config.webhookKey))
      .update(`org:${organizationId}`)
      .digest('hex');
  }

  private organizationOf(value: unknown): string | null {
    const m = metadata.safeParse(value);
    if (!m.success) return null;
    const expected = Buffer.from(this.sign(m.data.organization_id));
    const got = Buffer.from(m.data.organization_sig);
    return got.length === expected.length && timingSafeEqual(got, expected)
      ? m.data.organization_id
      : null;
  }

  private cartItem(plan: PaidPlan, seats: number) {
    const productId = this.config.products.plans[plan];
    if (!productId) throw new Error(`produit Dodo non configuré : ${plan}`);
    const extra = seats - PLANS[plan].includedSeats;
    const addonId = this.config.products.seatAddons[plan];
    if (extra > 0 && !addonId) throw new Error(`add-on de siège non configuré : ${plan}`);
    return {
      product_id: productId,
      quantity: 1,
      addons: extra > 0 ? [{ addon_id: addonId!, quantity: extra }] : [],
    };
  }

  private httpsUrl(value: unknown): string {
    const url = z.url().parse(value);
    if (new URL(url).protocol !== 'https:') throw new Error('URL de paiement non sécurisée');
    return url;
  }

  async createCheckout(req: CheckoutRequest): Promise<{ url: string }> {
    let item;
    if (req.item.kind === 'plan') {
      if (req.item.plan === 'free') throw new Error('formule gratuite : aucun paiement');
      item = this.cartItem(req.item.plan, req.item.seats);
    } else {
      const productId = this.config.products.packs[req.item.pack];
      if (!productId) throw new Error(`produit Dodo non configuré : ${req.item.pack}`);
      item = { product_id: productId, quantity: 1 };
    }
    const out = await this.api('POST', '/checkouts', {
      product_cart: [item],
      ...(req.customer ? { customer: req.customer } : {}),
      return_url: req.successUrl,
      cancel_url: req.cancelUrl,
      metadata: {
        organization_id: req.organizationId,
        organization_sig: this.sign(req.organizationId),
      },
    });
    return { url: this.httpsUrl((out as { checkout_url?: unknown }).checkout_url) };
  }

  async changePlan(providerRef: string, next: { plan: PlanCode; seats: number }): Promise<void> {
    if (next.plan === 'free') throw new Error('résiliation : passer par le portail');
    await this.api('POST', `/subscriptions/${encodeURIComponent(providerRef)}/change-plan`, {
      ...this.cartItem(next.plan, next.seats),
      // Différence au prorata encaissée tout de suite, date de facturation inchangée.
      proration_billing_mode: 'prorated_immediately_keep_cycle',
    });
  }

  async createPortal(providerRef: string, returnUrl: string): Promise<{ url: string }> {
    const sub = (await this.api('GET', `/subscriptions/${encodeURIComponent(providerRef)}`)) as {
      customer?: { customer_id?: unknown };
    };
    const customer = z.string().min(1).max(200).parse(sub.customer?.customer_id);
    const out = await this.api(
      'POST',
      `/customers/${encodeURIComponent(customer)}/customer-portal/session?return_url=${encodeURIComponent(returnUrl)}`,
    );
    return { url: this.httpsUrl((out as { link?: unknown }).link) };
  }

  private planOf(productId: string): PaidPlan | undefined {
    return (Object.entries(this.config.products.plans) as [PaidPlan, string][]).find(
      ([, id]) => id === productId,
    )?.[0];
  }

  async parseWebhook(rawBody: string, headers: Headers): Promise<BillingEvent | null> {
    const { id } = verifyStandardWebhook(rawBody, headers, this.config.webhookKey);
    const body = envelope.parse(JSON.parse(rawBody));
    const base = { eventId: id, occurredAt: iso(body.timestamp) };
    const [family] = body.type.split('.');
    if (family === 'subscription') return this.subscriptionEvent(body.type, body.data, base);
    if (body.type === 'payment.succeeded') return this.packEvent(body.data, base);
    const state = {
      'refund.succeeded': 'refunded',
      'dispute.opened': 'dispute_opened',
      'dispute.won': 'dispute_won',
      'dispute.cancelled': 'dispute_won',
      'dispute.lost': 'dispute_lost',
      'dispute.accepted': 'dispute_lost',
      'dispute.expired': 'dispute_lost',
    }[body.type];
    if (!state) return null;
    return this.reversalEvent(state, body.data, base);
  }

  private subscriptionEvent(
    type: string,
    data: Record<string, unknown>,
    base: { eventId: string; occurredAt: string },
  ): BillingEvent | null {
    const kind = {
      'subscription.active': 'subscription.activated',
      'subscription.unpaused': 'subscription.activated',
      'subscription.renewed': 'subscription.renewed',
      'subscription.plan_changed': 'subscription.plan_changed',
      'subscription.past_due': 'subscription.past_due',
      'subscription.on_hold': 'subscription.on_hold',
      'subscription.paused': 'subscription.on_hold',
      'subscription.cancelled': 'subscription.canceled',
      'subscription.expired': 'subscription.canceled',
      'subscription.failed': 'subscription.canceled',
    }[type];
    if (!kind) return null;
    const s = subscriptionData.parse(data);
    const organizationId = this.organizationOf(s.metadata);
    if (!organizationId) return ignore(`${type} sans organisation signée`);
    const common = { ...base, organizationId, providerRef: s.subscription_id };
    if (
      kind === 'subscription.past_due' ||
      kind === 'subscription.on_hold' ||
      kind === 'subscription.canceled'
    )
      return billingEventSchema.parse({ ...common, type: kind });
    const plan = this.planOf(s.product_id);
    if (!plan) return ignore(`produit inconnu (${type})`);
    const addon = this.config.products.seatAddons[plan];
    const extra = s.addons?.find((a) => a.addon_id === addon)?.quantity ?? 0;
    return billingEventSchema.parse({
      ...common,
      type: kind,
      plan,
      seats: PLANS[plan].includedSeats + extra,
      periodStart: iso(s.previous_billing_date),
      periodEnd: iso(s.next_billing_date),
      ...(kind === 'subscription.activated' ? { provider: this.code } : {}),
    });
  }

  private packEvent(
    data: Record<string, unknown>,
    base: { eventId: string; occurredAt: string },
  ): BillingEvent | null {
    const p = paymentData.parse(data);
    // Le paiement d'un abonnement est traité par les événements `subscription.*`.
    if (p.subscription_id) return null;
    const line = p.product_cart?.[0];
    const pack = PACKS.find((x) => this.config.products.packs[x.code] === line?.product_id);
    if (!line || !pack) return ignore('paiement sans pack connu');
    const organizationId = this.organizationOf(p.metadata);
    if (!organizationId) return ignore('paiement sans organisation signée');
    return billingEventSchema.parse({
      ...base,
      organizationId,
      type: 'pack.purchased',
      pack: pack.code,
      quantity: line.quantity,
      paymentRef: p.payment_id,
    });
  }

  /** Remboursements et litiges : l'organisation est relue sur le paiement d'origine. */
  private async reversalEvent(
    state: string,
    data: Record<string, unknown>,
    base: { eventId: string; occurredAt: string },
  ): Promise<BillingEvent | null> {
    const ref = z
      .object({ payment_id: z.string().min(1).max(200), is_partial: z.boolean().nullish() })
      .parse(data);
    // Remboursement partiel : geste commercial, rien n'est retiré automatiquement.
    if (state === 'refunded' && ref.is_partial) return ignore('remboursement partiel');
    const p = paymentData.parse(
      await this.api('GET', `/payments/${encodeURIComponent(ref.payment_id)}`),
    );
    const organizationId = this.organizationOf(p.metadata);
    if (!organizationId) return ignore('litige ou remboursement sans organisation signée');
    return billingEventSchema.parse({
      ...base,
      // Identifiant stable par paiement et par étape : ordre et doublons maîtrisés.
      eventId: `rev:${state}:${p.payment_id}`,
      organizationId,
      type: 'payment.reversed',
      state,
      target: p.subscription_id ? 'subscription' : 'pack',
      paymentRef: p.payment_id,
      ...(p.created_at ? { paidAt: iso(p.created_at) } : {}),
    });
  }
}
