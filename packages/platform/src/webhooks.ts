/**
 * Webhooks sortants au format Standard Webhooks : en-têtes `webhook-id`, `webhook-timestamp`,
 * `webhook-signature` (`v1,` + HMAC-SHA256 base64 de `id.timestamp.corps`), secret `whsec_…`.
 * Destinations HTTPS publiques seulement (safeFetch), reprises exponentielles, désactivation.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { AppError, assertSafeUrl, safeFetch } from '@scoutra/core';
import { decryptSecret, encryptSecret, type EncryptedSecret, type Keyring } from '@scoutra/crypto';
import { WEBHOOK_EVENTS, outputProspects } from '@scoutra/crm';
import {
  and,
  count,
  desc,
  eq,
  lockOrgQuotas,
  lte,
  schema,
  sql,
  walletBalanceMc,
  withTenant,
  writeAudit,
  type Database,
  type Transaction,
} from '@scoutra/db';
import { planFor } from '@scoutra/queue';
import { z } from 'zod';
import type { Mode } from './billing';

export const MAX_WEBHOOKS = 20;
/** Délais entre tentatives (secondes) ; au-delà, la livraison est abandonnée. */
export const RETRY_DELAYS = [10, 60, 300, 1800, 7200, 21_600, 86_400];
/** Échecs consécutifs avant désactivation de l'adresse. */
export const DISABLE_AFTER = 20;

const urlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine((u) => {
    try {
      return assertSafeUrl(u).protocol === 'https:';
    } catch {
      return false;
    }
  }, 'URL HTTPS publique attendue');
const eventsSchema = z.array(z.enum(WEBHOOK_EVENTS)).min(1).max(WEBHOOK_EVENTS.length);

export const webhookInputSchema = z
  .object({
    url: urlSchema,
    description: z.string().trim().max(200).optional(),
    events: eventsSchema,
  })
  .strict();
export const webhookPatchSchema = z
  .object({
    url: urlSchema.optional(),
    description: z.string().trim().max(200).optional(),
    events: eventsSchema.optional(),
    enabled: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'au moins un champ');

type Hook = typeof schema.webhooks.$inferSelect;
export const webhookView = (w: Hook) => ({
  id: w.id,
  url: w.url,
  description: w.description,
  events: w.events,
  enabled: w.enabled,
  failing: w.failures > 0,
  disabledReason: w.disabledReason,
  createdAt: w.createdAt,
});

export const newWebhookSecret = () => `whsec_${randomBytes(32).toString('base64')}`;
const purpose = 'webhook_secret';

export function signWebhook(secret: string, id: string, timestamp: number, body: string): string {
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  return `v1,${createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64')}`;
}

/** Exemple de vérification côté client (utilisé par les tests). */
export function verifyWebhook(
  secret: string,
  headers: Record<string, string>,
  body: string,
  now = Math.floor(Date.now() / 1000),
): boolean {
  const ts = Number(headers['webhook-timestamp']);
  if (!Number.isFinite(ts) || Math.abs(now - ts) > 300) return false;
  const expected = Buffer.from(signWebhook(secret, headers['webhook-id'] ?? '', ts, body));
  return (headers['webhook-signature'] ?? '').split(' ').some((s) => {
    const got = Buffer.from(s);
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

type Who = { orgId: string; userId: string };

/** Portée de LECTURE exigée d'une clé pour s'abonner à un événement (revue H2). */
export const EVENT_SCOPES: Record<(typeof WEBHOOK_EVENTS)[number], string> = {
  'prospect.delivered': 'prospects:read',
  'signal.detected': 'prospects:read',
  'message.drafted': 'prospects:read',
  'message.replied': 'prospects:read',
  'message.approved': 'prospects:read',
  'message.sent': 'prospects:read',
  'meeting.booked': 'prospects:read',
  'task.due': 'prospects:read',
  'prospect.stage_changed': 'prospects:read',
  'mission.run_completed': 'missions:read',
  'campaign.completed': 'missions:read',
  'credits.low': 'usage:read',
  'suppression.added': 'suppressions:write',
};

export function assertEventScopes(
  scopes: readonly string[],
  events: readonly (typeof WEBHOOK_EVENTS)[number][],
): void {
  const missing = events.find((e) => !scopes.includes(EVENT_SCOPES[e]));
  if (missing) throw new AppError('forbidden', `portée ${EVENT_SCOPES[missing]} requise`);
}

/** Désactive les webhooks créés par une clé (révocation, rotation). */
export async function disableTokenWebhooks(tx: Transaction, tokenId: string): Promise<number> {
  const w = schema.webhooks;
  const rows = await tx
    .update(w)
    .set({ enabled: false, disabledReason: 'api_key_revoked' })
    .where(eq(w.tokenId, tokenId))
    .returning({ id: w.id });
  return rows.length;
}

/** Offre sans API : ni webhooks. Licence auto-hébergée : tout est compris. */
async function webhooksAllowed(tx: Transaction, mode: Mode, now: Date): Promise<boolean> {
  return mode === 'license' || (await planFor(tx, now)).plan.apiRequestsPerMinute > 0;
}

/**
 * Offre rétrogradée (essai terminé, abonnement ou pack échu) : les webhooks actifs sont suspendus
 * (`plan`), jamais supprimés. Après remontée d'offre, l'utilisateur les réactive lui-même.
 */
export async function suspendWebhooksForPlan(
  tx: Transaction,
  orgId: string,
  mode: Mode,
  now = new Date(),
): Promise<void> {
  if (await webhooksAllowed(tx, mode, now)) return;
  const w = schema.webhooks;
  const rows = await tx
    .update(w)
    .set({ enabled: false, disabledReason: 'plan' })
    .where(eq(w.enabled, true))
    .returning({ id: w.id });
  for (const r of rows)
    await writeAudit(tx, {
      orgId,
      actorType: 'system',
      action: 'webhook.suspended_plan',
      targetType: 'webhook',
      targetId: r.id,
    });
}

/** La clé à l'origine de l'abonnement est-elle toujours valable ? */
async function tokenStillValid(tx: Transaction, tokenId: string, now: Date): Promise<boolean> {
  const t = schema.apiTokens;
  const [row] = await tx
    .select({
      revokedAt: t.revokedAt,
      expiresAt: t.expiresAt,
      role: schema.members.role,
    })
    .from(t)
    .leftJoin(schema.members, eq(schema.members.userId, t.createdBy))
    .where(eq(t.id, tokenId));
  return (
    !!row &&
    !row.revokedAt &&
    (!row.expiresAt || row.expiresAt > now) &&
    (row.role === 'owner' || row.role === 'admin')
  );
}
async function alertAdmins(tx: Transaction, orgId: string, url: string) {
  const admins = await tx
    .select({ userId: schema.members.userId })
    .from(schema.members)
    .where(sql`${schema.members.role} in ('owner', 'admin')`);
  if (admins.length)
    await tx.insert(schema.notifications).values(
      admins.map((a) => ({
        organizationId: orgId,
        userId: a.userId,
        title: `Webhook ajouté par une clé d’API : ${new URL(url).host}`.slice(0, 200),
        link: '/settings/developers',
      })),
    );
}

const audit = (
  tx: Transaction,
  o: Who,
  action: string,
  id: string,
  metadata: Record<string, unknown> = {},
) =>
  writeAudit(tx, {
    metadata,
    orgId: o.orgId,
    actorType: 'user',
    actorUserId: o.userId,
    action,
    targetType: 'webhook',
    targetId: id,
  });

export async function listWebhooks(tx: Transaction) {
  const w = schema.webhooks;
  return (await tx.select().from(w).orderBy(desc(w.createdAt)).limit(100)).map(webhookView);
}

export async function createWebhook(
  tx: Transaction,
  o: Who & { keyring: Keyring; mode: Mode; tokenId?: string },
  input: z.infer<typeof webhookInputSchema>,
) {
  const w = schema.webhooks;
  if (!(await webhooksAllowed(tx, o.mode, new Date()))) throw new AppError('plan_required');
  await lockOrgQuotas(tx, o.orgId);
  const [n] = await tx.select({ n: count() }).from(w);
  if ((n?.n ?? 0) >= MAX_WEBHOOKS) throw new AppError('quota_exceeded', 'webhooks');
  const secret = newWebhookSecret();
  const [row] = await tx
    .insert(w)
    .values({
      organizationId: o.orgId,
      url: input.url,
      description: input.description,
      events: [...new Set(input.events)],
      secret: encryptSecret(secret, { orgId: o.orgId, purpose }, o.keyring),
      createdBy: o.userId,
      tokenId: o.tokenId,
    })
    .returning();
  await audit(tx, o, 'webhook.created', row!.id, o.tokenId ? { tokenId: o.tokenId } : {});
  if (o.tokenId) await alertAdmins(tx, o.orgId, row!.url);
  return { webhook: webhookView(row!), secret };
}

export async function patchWebhook(
  tx: Transaction,
  o: Who & { mode: Mode },
  id: string,
  input: z.infer<typeof webhookPatchSchema>,
) {
  const w = schema.webhooks;
  const cur = await hookOr404(tx, id);
  if (input.enabled && !(await webhooksAllowed(tx, o.mode, new Date())))
    throw new AppError('plan_required');
  if (input.enabled && cur.tokenId && !(await tokenStillValid(tx, cur.tokenId, new Date())))
    throw new AppError('conflict', 'clé d’origine révoquée : créez un nouveau webhook');
  const [row] = await tx
    .update(w)
    .set({ ...input, ...(input.enabled ? { failures: 0, disabledReason: null } : {}) })
    .where(eq(w.id, id))
    .returning();
  if (!row) throw new AppError('not_found');
  await audit(tx, o, 'webhook.updated', id);
  return webhookView(row);
}

export async function deleteWebhook(tx: Transaction, o: Who, id: string) {
  const w = schema.webhooks;
  const [row] = await tx.delete(w).where(eq(w.id, id)).returning({ id: w.id });
  if (!row) throw new AppError('not_found');
  await audit(tx, o, 'webhook.deleted', id);
}

export async function rotateWebhookSecret(
  tx: Transaction,
  o: Who & { keyring: Keyring },
  id: string,
) {
  const w = schema.webhooks;
  const secret = newWebhookSecret();
  const [row] = await tx
    .update(w)
    .set({ secret: encryptSecret(secret, { orgId: o.orgId, purpose }, o.keyring) })
    .where(eq(w.id, id))
    .returning({ id: w.id });
  if (!row) throw new AppError('not_found');
  await audit(tx, o, 'webhook.secret_rotated', id);
  return { secret };
}

async function hookOr404(tx: Transaction, id: string) {
  const [h] = await tx.select().from(schema.webhooks).where(eq(schema.webhooks.id, id));
  if (!h) throw new AppError('not_found');
  return h;
}

/** Événement d'essai envoyé par la même chaîne que les vrais. */
export async function testWebhook(tx: Transaction, o: Who, id: string) {
  await hookOr404(tx, id);
  const [d] = await tx
    .insert(schema.webhookDeliveries)
    .values({ organizationId: o.orgId, webhookId: id, event: 'webhook.test', ref: {} })
    .returning({ id: schema.webhookDeliveries.id });
  return { deliveryId: d!.id };
}

export async function listDeliveries(tx: Transaction, webhookId: string) {
  await hookOr404(tx, webhookId);
  const d = schema.webhookDeliveries;
  const rows = await tx
    .select()
    .from(d)
    .where(eq(d.webhookId, webhookId))
    .orderBy(desc(d.createdAt))
    .limit(100);
  return rows.map((r) => ({
    id: r.id,
    event: r.event,
    state: r.state,
    status: r.status,
    attempts: r.attempts,
    durationMs: r.durationMs,
    createdAt: r.createdAt,
    deliveredAt: r.deliveredAt,
  }));
}

/** Rejeu manuel : nouvelle livraison du même événement. */
export async function replayDelivery(
  tx: Transaction,
  o: Who,
  webhookId: string,
  deliveryId: string,
) {
  const d = schema.webhookDeliveries;
  const [old] = await tx
    .select()
    .from(d)
    .where(and(eq(d.id, deliveryId), eq(d.webhookId, webhookId)));
  if (!old) throw new AppError('not_found');
  const [row] = await tx
    .insert(d)
    .values({ organizationId: o.orgId, webhookId, event: old.event, ref: old.ref })
    .returning({ id: d.id });
  return { deliveryId: row!.id };
}

/** Contenu rendu au moment de l'envoi : droits des sources et oppositions à jour. */
async function renderData(
  tx: Transaction,
  orgId: string,
  keyring: Keyring,
  event: string,
  ref: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (typeof ref.prospectId === 'string') {
    const [p] = await tx
      .select()
      .from(schema.prospects)
      .where(eq(schema.prospects.id, ref.prospectId));
    const { items } = await outputProspects(tx, p ? [p] : [], {
      orgId,
      channel: 'api',
      keyring,
    });
    const base = { prospectId: ref.prospectId, messageId: ref.messageId ?? null };
    return items[0]
      ? { ...base, ...items[0] }
      : { ...base, restricted: true, stage: p?.stageKey ?? null };
  }
  if (event === 'credits.low') return { balance: (await walletBalanceMc(tx, orgId)) / 1000 };
  return { ...ref };
}

export type WebhookSender = (
  url: string,
  headers: Record<string, string>,
  body: string,
) => Promise<number>;

export const safeSender: WebhookSender = async (url, headers, body) => {
  const res = await safeFetch(url, {
    method: 'POST',
    headers,
    body,
    timeoutMs: 10_000,
    totalTimeoutMs: 15_000,
    maxBytes: 64 * 1024,
  });
  return res.status;
};

/**
 * Une livraison : réservée par bail (jamais deux envois simultanés), signée, envoyée, puis
 * reprogrammée avec un délai croissant en cas d'échec.
 */
export async function deliverWebhook(
  db: Database,
  o: {
    orgId: string;
    deliveryId: string;
    keyring: Keyring;
    mode: Mode;
    send?: WebhookSender;
    now?: Date;
  },
): Promise<'delivered' | 'retry' | 'failed' | 'skipped'> {
  const now = o.now ?? new Date();
  const d = schema.webhookDeliveries;
  const w = schema.webhooks;
  const job = await withTenant(db, { orgId: o.orgId }, async (tx) => {
    const [row] = await tx
      .update(d)
      .set({ nextAttemptAt: new Date(now.getTime() + 120_000) })
      .where(and(eq(d.id, o.deliveryId), eq(d.state, 'pending'), lte(d.nextAttemptAt, now)))
      .returning();
    if (!row) return null;
    await suspendWebhooksForPlan(tx, o.orgId, o.mode, now);
    if (!(await webhooksAllowed(tx, o.mode, now))) {
      await tx.update(d).set({ state: 'failed' }).where(eq(d.id, row.id));
      return null;
    }
    const [hook] = await tx.select().from(w).where(eq(w.id, row.webhookId));
    if (!hook || (!hook.enabled && row.event !== 'webhook.test')) {
      await tx.update(d).set({ state: 'failed' }).where(eq(d.id, row.id));
      return null;
    }
    // Clé révoquée, expirée ou créateur retiré : l'abonnement s'arrête (revue H2).
    if (hook.tokenId && !(await tokenStillValid(tx, hook.tokenId, now))) {
      await disableTokenWebhooks(tx, hook.tokenId);
      await tx.update(d).set({ state: 'failed' }).where(eq(d.id, row.id));
      return null;
    }
    const data = await renderData(
      tx,
      o.orgId,
      o.keyring,
      row.event,
      row.ref as Record<string, unknown>,
    );
    return { row, hook, data };
  });
  if (!job) return 'skipped';
  const { row, hook, data } = job;
  const body = JSON.stringify({
    id: row.id,
    type: row.event,
    timestamp: row.createdAt.toISOString(),
    data,
  });
  const secret = decryptSecret(
    hook.secret as EncryptedSecret,
    { orgId: o.orgId, purpose },
    o.keyring,
  );
  const ts = Math.floor(now.getTime() / 1000);
  const started = Date.now();
  let status: number | null = null;
  try {
    status = await (o.send ?? safeSender)(
      hook.url,
      {
        'content-type': 'application/json',
        'webhook-id': row.id,
        'webhook-timestamp': String(ts),
        'webhook-signature': signWebhook(secret, row.id, ts, body),
      },
      body,
    );
  } catch {
    status = null;
  }
  const ok = status !== null && status >= 200 && status < 300;
  const attempts = row.attempts + 1;
  const delay = RETRY_DELAYS[attempts - 1];
  const outcome = ok ? 'delivered' : delay === undefined ? 'failed' : 'retry';
  await withTenant(db, { orgId: o.orgId }, async (tx) => {
    await tx
      .update(d)
      .set({
        attempts,
        status,
        durationMs: Date.now() - started,
        state: ok ? 'delivered' : delay === undefined ? 'failed' : 'pending',
        deliveredAt: ok ? now : null,
        nextAttemptAt: new Date(now.getTime() + (delay ?? 0) * 1000),
      })
      .where(eq(d.id, row.id));
    const [after] = await tx
      .update(w)
      .set({ failures: ok ? 0 : sql`${w.failures} + 1` })
      .where(eq(w.id, hook.id))
      .returning({ failures: w.failures, enabled: w.enabled });
    if (after && after.enabled && after.failures >= DISABLE_AFTER) {
      await tx
        .update(w)
        .set({ enabled: false, disabledReason: 'too_many_failures' })
        .where(eq(w.id, hook.id));
      await writeAudit(tx, {
        orgId: o.orgId,
        actorType: 'system',
        action: 'webhook.disabled',
        targetType: 'webhook',
        targetId: hook.id,
      });
    }
  });
  return outcome;
}
