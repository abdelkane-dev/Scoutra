import { createHmac } from 'node:crypto';
import type { safeFetch } from '@scoutra/core';
import { describe, expect, it, vi } from 'vitest';
import { DodoProvider, InvalidSignatureError, verifyStandardWebhook } from '../src';

/** Charges utiles SIMULÉES, au format documenté par Dodo, signées localement. */
const KEY = Buffer.from('cle-de-test-pour-webhooks-0123456789');
const SECRET = `whsec_${KEY.toString('base64')}`;
const ORG = '6a0f6f8e-1111-4222-8333-944444444444';
const now = () => Math.floor(Date.now() / 1000);

function signed(body: unknown, o: { id?: string; ts?: number; key?: Buffer } = {}) {
  const raw = JSON.stringify(body);
  const id = o.id ?? 'msg_0001';
  const ts = String(o.ts ?? now());
  const sig = createHmac('sha256', o.key ?? KEY)
    .update(`${id}.${ts}.${raw}`)
    .digest('base64');
  return {
    raw,
    headers: new Headers({
      'webhook-id': id,
      'webhook-timestamp': ts,
      'webhook-signature': `v1,AAAA v1,${sig}`,
    }),
  };
}

const meta = {
  organization_id: ORG,
  organization_sig: createHmac('sha256', KEY).update(`org:${ORG}`).digest('hex'),
};

const calls: { url: string; method?: string; body?: string; auth?: string }[] = [];
const answers: Record<string, unknown> = {};
const http = vi.fn(async (url: string, opts: Record<string, unknown> = {}) => {
  calls.push({
    url,
    method: opts.method as string,
    body: opts.body as string,
    auth: (opts.headers as Record<string, string>).authorization,
  });
  const path = new URL(url).pathname;
  return {
    status: path in answers ? 200 : 404,
    url,
    headers: {},
    body: Buffer.from(JSON.stringify(answers[path] ?? {})),
  };
});

const provider = new DodoProvider(
  {
    apiKey: 'dodo_test_cle_fictive',
    webhookKey: SECRET,
    environment: 'test',
    products: {
      plans: { research: 'pdt_research', pipeline: 'pdt_pipeline' },
      packs: { pack_500: 'pdt_pack500' },
      seatAddons: { pipeline: 'adn_seat' },
    },
  },
  http as unknown as typeof safeFetch,
);

const parse = (body: unknown, o?: Parameters<typeof signed>[1]) => {
  const s = signed(body, o);
  return provider.parseWebhook(s.raw, s.headers);
};
const event = (type: string, data: object) => ({
  business_id: 'bus_1',
  type,
  timestamp: '2027-01-02T10:00:00.123456Z',
  data,
});
const subscription = {
  subscription_id: 'sub_1',
  product_id: 'pdt_pipeline',
  previous_billing_date: '2027-01-02T10:00:00Z',
  next_billing_date: '2027-02-02T10:00:00Z',
  addons: [{ addon_id: 'adn_seat', quantity: 2 }],
  metadata: meta,
};

describe('webhooks Standard Webhooks', () => {
  it('accepte une signature juste, refuse falsification, autre clé, trop ancien, absent', () => {
    const ok = signed({ a: 1 });
    expect(verifyStandardWebhook(ok.raw, ok.headers, SECRET)).toEqual({ id: 'msg_0001' });
    const bad = [
      [ok.raw + ' ', ok.headers],
      [ok.raw, signed({ a: 1 }, { key: Buffer.alloc(32, 7) }).headers],
      [ok.raw, signed({ a: 1 }, { ts: now() - 600 }).headers],
      [ok.raw, signed({ a: 1 }, { ts: now() + 600 }).headers],
      [ok.raw, new Headers()],
    ] as const;
    for (const [raw, headers] of bad)
      expect(() => verifyStandardWebhook(raw, headers, SECRET)).toThrow(InvalidSignatureError);
  });

  it('traduit les événements d’abonnement (formule, sièges, période)', async () => {
    await expect(parse(event('subscription.active', subscription))).resolves.toMatchObject({
      type: 'subscription.activated',
      eventId: 'msg_0001',
      organizationId: ORG,
      plan: 'pipeline',
      seats: 5,
      providerRef: 'sub_1',
      provider: 'dodo',
      periodEnd: '2027-02-02T10:00:00.000Z',
    });
    for (const [from, to] of [
      ['subscription.renewed', 'subscription.renewed'],
      ['subscription.plan_changed', 'subscription.plan_changed'],
      ['subscription.past_due', 'subscription.past_due'],
      ['subscription.on_hold', 'subscription.on_hold'],
      ['subscription.cancelled', 'subscription.canceled'],
      ['subscription.expired', 'subscription.canceled'],
    ])
      await expect(parse(event(from!, subscription))).resolves.toMatchObject({ type: to });
    await expect(parse(event('subscription.updated', subscription))).resolves.toBeNull();
  });

  it('ignore une organisation non signée (métadonnées choisies par l’acheteur)', async () => {
    const forged = { ...subscription, metadata: { ...meta, organization_sig: 'a'.repeat(64) } };
    await expect(parse(event('subscription.active', forged))).resolves.toBeNull();
    await expect(
      parse(event('subscription.active', { ...subscription, metadata: {} })),
    ).resolves.toBeNull();
  });

  it('un paiement de pack crédite ; un paiement d’abonnement est ignoré', async () => {
    const payment = {
      payment_id: 'pay_1',
      subscription_id: null,
      product_cart: [{ product_id: 'pdt_pack500', quantity: 2 }],
      metadata: meta,
    };
    await expect(parse(event('payment.succeeded', payment))).resolves.toMatchObject({
      type: 'pack.purchased',
      pack: 'pack_500',
      quantity: 2,
      paymentRef: 'pay_1',
    });
    await expect(
      parse(event('payment.succeeded', { ...payment, subscription_id: 'sub_1' })),
    ).resolves.toBeNull();
  });

  it('remboursement et litiges : organisation relue sur le paiement ; partiel ignoré', async () => {
    answers['/payments/pay_2'] = {
      payment_id: 'pay_2',
      subscription_id: 'sub_1',
      created_at: '2027-01-02T10:00:00Z',
      metadata: meta,
    };
    for (const [type, state] of [
      ['refund.succeeded', 'refunded'],
      ['dispute.opened', 'dispute_opened'],
      ['dispute.won', 'dispute_won'],
      ['dispute.lost', 'dispute_lost'],
    ])
      await expect(parse(event(type!, { payment_id: 'pay_2' }))).resolves.toMatchObject({
        type: 'payment.reversed',
        state,
        target: 'subscription',
        eventId: `rev:${state}:pay_2`,
        organizationId: ORG,
      });
    await expect(
      parse(event('refund.succeeded', { payment_id: 'pay_2', is_partial: true })),
    ).resolves.toBeNull();
    // Prestataire injoignable : erreur (donc nouvel essai), pas un refus de signature.
    await expect(parse(event('dispute.opened', { payment_id: 'pay_404' }))).rejects.toThrow('404');
  });

  it('crée la session de paiement avec l’organisation signée, change d’offre, ouvre le portail', async () => {
    calls.length = 0;
    answers['/checkouts'] = { session_id: 'cks_1', checkout_url: 'https://test.checkout/x' };
    const out = await provider.createCheckout({
      organizationId: ORG,
      item: { kind: 'plan', plan: 'pipeline', seats: 4 },
      successUrl: 'https://app.test/ok',
      cancelUrl: 'https://app.test/non',
    });
    expect(out.url).toBe('https://test.checkout/x');
    expect(calls[0]).toMatchObject({
      url: 'https://test.dodopayments.com/checkouts',
      auth: 'Bearer dodo_test_cle_fictive',
    });
    expect(JSON.parse(calls[0]!.body!)).toMatchObject({
      product_cart: [
        { product_id: 'pdt_pipeline', addons: [{ addon_id: 'adn_seat', quantity: 1 }] },
      ],
      metadata: meta,
    });

    answers['/subscriptions/sub_1/change-plan'] = {};
    await provider.changePlan('sub_1', { plan: 'research', seats: 1 });
    expect(JSON.parse(calls[1]!.body!)).toMatchObject({
      product_id: 'pdt_research',
      proration_billing_mode: 'prorated_immediately_keep_cycle',
    });

    answers['/subscriptions/sub_1'] = { customer: { customer_id: 'cus_1' } };
    answers['/customers/cus_1/customer-portal/session'] = { link: 'https://test.portal/x' };
    await expect(provider.createPortal('sub_1', 'https://app.test/b')).resolves.toEqual({
      url: 'https://test.portal/x',
    });
    await expect(
      provider.createCheckout({
        organizationId: ORG,
        item: { kind: 'plan', plan: 'api_scale', seats: 5 },
        successUrl: 'https://app.test/ok',
        cancelUrl: 'https://app.test/non',
      }),
    ).rejects.toThrow('non configuré');
  });
});
