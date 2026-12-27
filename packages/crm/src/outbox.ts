/**
 * Bus d'événements du domaine (voir docs/architecture/systeme.md). `emitEvent` s'appelle DANS la
 * transaction métier : l'événement et ses livraisons sont écrits avec elle (outbox
 * transactionnelle). Deux sortes de consommateurs :
 * - transactionnels (automatisations, webhooks) : exécutés dans la même transaction ;
 * - asynchrones (notifications, connecteurs) : une ligne `event_deliveries`, traitée par le
 *   worker (au moins une fois, ordre par prospect, reprises, file des échecs).
 * Les événements ne portent que des identifiants et des codes.
 */
import {
  and,
  asc,
  eq,
  lt,
  lte,
  schema,
  sql,
  withTenant,
  type Database,
  type Transaction,
} from '@scoutra/db';
import { runAutomations, type AutomationEvent } from './automations';

/** Événements auxquels l'extérieur peut s'abonner (webhooks, API, connecteurs). */
export const WEBHOOK_EVENTS = [
  'prospect.delivered',
  'signal.detected',
  'mission.run_completed',
  'campaign.completed',
  'message.drafted',
  'message.approved',
  'message.sent',
  'message.replied',
  'prospect.stage_changed',
  'meeting.booked',
  'task.due',
  'credits.low',
  'suppression.added',
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

/**
 * `prospect.found` reste interne : un prospect retenu n'est annoncé à l'extérieur
 * (`prospect.delivered`) qu'après la validation humaine quand la mission l'exige.
 */
export const DOMAIN_EVENTS = [
  ...WEBHOOK_EVENTS,
  'prospect.found',
  'contact.opposed',
  'data.purge_requested',
] as const;
export type DomainEventType = (typeof DOMAIN_EVENTS)[number];

export type EventData = Record<string, string | number | string[]>;
export type DomainEvent = typeof schema.domainEvents.$inferSelect;

export interface EmitOptions {
  /** `app` par défaut ; `automation` ou `connector:<id>` pour éviter les boucles. */
  origin?: string;
  /** Un même événement n'est enregistré qu'une fois. */
  dedupeKey?: string;
  /** Destinataires asynchrones désignés (en plus des abonnés). */
  consumers?: string[];
  /** Contenu chiffré joint à la livraison, effacé une fois traitée. */
  secret?: unknown;
}

/** Consommateur asynchrone « notifications » : les événements qu'il suit. */
export const NOTIFY_EVENTS: readonly DomainEventType[] = ['meeting.booked', 'task.due'];

/** Écrit l'événement et ses livraisons ; renvoie le nombre de webhooks concernés. */
export async function emitEvent(
  tx: Transaction,
  orgId: string,
  event: DomainEventType,
  ref: EventData = {},
  opts: EmitOptions = {},
): Promise<number> {
  const subjectId = typeof ref.prospectId === 'string' ? ref.prospectId : null;
  const [row] = await tx
    .insert(schema.domainEvents)
    .values({
      organizationId: orgId,
      type: event,
      subjectId,
      data: ref,
      origin: opts.origin ?? 'app',
      dedupeKey: opts.dedupeKey,
    })
    .onConflictDoNothing()
    .returning();
  if (!row) return 0;
  await enqueueDeliveries(tx, orgId, row, opts);
  const hooks = await enqueueWebhooks(tx, orgId, event, ref);
  if (row.origin !== 'automation') await applyAutomations(tx, orgId, row);
  return hooks;
}

/** Consommateur transactionnel « webhooks » : boîte d'envoi existante, inchangée. */
async function enqueueWebhooks(
  tx: Transaction,
  orgId: string,
  event: DomainEventType,
  ref: EventData,
): Promise<number> {
  if (!(WEBHOOK_EVENTS as readonly string[]).includes(event)) return 0;
  const w = schema.webhooks;
  const hooks = await tx
    .select({ id: w.id })
    .from(w)
    .where(and(eq(w.enabled, true), sql`${event} = any(${w.events})`));
  if (hooks.length)
    await tx
      .insert(schema.webhookDeliveries)
      .values(hooks.map((h) => ({ organizationId: orgId, webhookId: h.id, event, ref })));
  return hooks.length;
}

function automationEvent(e: DomainEvent): AutomationEvent | null {
  const d = e.data as { score?: number; signals?: string[]; stage?: string };
  if (!e.subjectId) return null;
  if (e.type === 'prospect.found')
    return {
      type: 'delivered',
      prospectId: e.subjectId,
      score: d.score ?? 0,
      signals: d.signals ?? [],
    };
  if (e.type === 'message.replied') return { type: 'replied', prospectId: e.subjectId };
  if ((e.type === 'prospect.stage_changed' || e.type === 'meeting.booked') && d.stage)
    return { type: 'stage_changed', prospectId: e.subjectId, stage: d.stage };
  return null;
}

/** Consommateur transactionnel « automatisations ». Ses effets ne redéclenchent pas de règle. */
async function applyAutomations(tx: Transaction, orgId: string, e: DomainEvent): Promise<void> {
  // `meeting.booked` accompagne déjà `prospect.stage_changed` : une seule exécution.
  if (e.type === 'meeting.booked') return;
  const a = automationEvent(e);
  if (!a) return;
  const moved: string[] = [];
  await runAutomations(tx, orgId, a, moved);
  for (const stage of moved)
    await emitEvent(
      tx,
      orgId,
      'prospect.stage_changed',
      { prospectId: a.prospectId, stage },
      { origin: 'automation' },
    );
}

/** Une livraison par consommateur asynchrone abonné. */
async function enqueueDeliveries(
  tx: Transaction,
  orgId: string,
  e: DomainEvent,
  opts: EmitOptions,
): Promise<void> {
  const consumers: string[] = [...(opts.consumers ?? [])];
  if ((NOTIFY_EVENTS as readonly string[]).includes(e.type)) consumers.push('notifications');
  const c = schema.connections;
  const subscribed = await tx
    .select({ id: c.id })
    .from(c)
    .where(and(eq(c.status, 'connected'), sql`${e.type} = any(${c.events})`));
  for (const s of subscribed)
    if (e.origin !== `connector:${s.id}`) consumers.push(`connector:${s.id}`);
  if (!consumers.length) return;
  await tx.insert(schema.eventDeliveries).values(
    consumers.map((consumer) => ({
      organizationId: orgId,
      eventId: e.id,
      consumer,
      orderingKey: e.subjectId ?? `event:${e.id}`,
      secret: opts.consumers?.includes(consumer) ? opts.secret : null,
    })),
  );
}

// ---- Traitement des livraisons asynchrones ----------------------------------------------------

/** Délais entre tentatives (secondes) ; au-delà, la livraison va dans la file des échecs. */
export const EVENT_RETRY_DELAYS = [10, 60, 300, 1800, 7200, 21_600];
const LEASE_SECONDS = 180;

/** Échec définitif : file des échecs immédiatement. */
export class PermanentDeliveryError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}
/** Fournisseur saturé ou coupé : reprise plus tard sans consommer de tentative. */
export class RetryLaterError extends Error {
  constructor(
    readonly seconds: number,
    readonly code = 'rate_limited',
  ) {
    super(code);
  }
}

export interface ConsumerHandler {
  /** Effets en base : même transaction que l'accusé (exactement une fois). */
  tx?: (tx: Transaction, orgId: string, e: DomainEvent) => Promise<void>;
  /** Effets externes : au moins une fois, le consommateur doit être idempotent. */
  io?: (orgId: string, e: DomainEvent, consumer: string, secret: unknown) => Promise<void>;
}

const errorCode = (err: unknown) => {
  const code = (err as { code?: unknown }).code;
  return (typeof code === 'string' ? code : 'error').slice(0, 100);
};

export async function processDelivery(
  db: Database,
  o: {
    orgId: string;
    deliveryId: string;
    handlers: (consumer: string) => ConsumerHandler | undefined;
    now?: Date;
  },
): Promise<'done' | 'retry' | 'dead' | 'skipped'> {
  const now = o.now ?? new Date();
  const t = { orgId: o.orgId };
  const d = schema.eventDeliveries;
  const claimed = await withTenant(db, t, async (tx) => {
    const [row] = await tx
      .update(d)
      .set({ nextAttemptAt: new Date(now.getTime() + LEASE_SECONDS * 1000) })
      .where(and(eq(d.id, o.deliveryId), eq(d.state, 'pending'), lte(d.nextAttemptAt, now)))
      .returning();
    if (!row) return null;
    // Ordre par prospect : une livraison plus ancienne encore en attente passe d'abord.
    const [earlier] = await tx
      .select({ id: d.id })
      .from(d)
      .where(
        and(
          eq(d.consumer, row.consumer),
          eq(d.orderingKey, row.orderingKey),
          eq(d.state, 'pending'),
          lt(d.eventId, row.eventId),
        ),
      )
      .orderBy(asc(d.eventId))
      .limit(1);
    if (earlier) {
      await tx.update(d).set({ nextAttemptAt: now }).where(eq(d.id, row.id));
      return null;
    }
    const [event] = await tx
      .select()
      .from(schema.domainEvents)
      .where(eq(schema.domainEvents.id, row.eventId));
    return event ? { row, event } : null;
  });
  if (!claimed) return 'skipped';
  const { row, event } = claimed;
  const finish = (tx: Transaction, set: Partial<typeof d.$inferInsert>) =>
    tx.update(d).set(set).where(eq(d.id, row.id));
  const done = {
    state: 'done',
    finishedAt: now,
    lastError: null,
    attempts: row.attempts + 1,
    secret: null,
  };
  try {
    const handler = o.handlers(row.consumer);
    if (!handler) throw new PermanentDeliveryError('unknown_consumer');
    if (handler.io) await handler.io(o.orgId, event, row.consumer, row.secret);
    await withTenant(db, t, async (tx) => {
      if (handler.tx) await handler.tx(tx, o.orgId, event);
      await finish(tx, done);
    });
    return 'done';
  } catch (err) {
    const later = err instanceof RetryLaterError;
    const attempts = later ? row.attempts : row.attempts + 1;
    const delay = later ? err.seconds : EVENT_RETRY_DELAYS[attempts - 1];
    const dead = err instanceof PermanentDeliveryError || delay === undefined;
    await withTenant(db, t, (tx) =>
      finish(tx, {
        attempts,
        lastError: errorCode(err),
        state: dead ? 'dead' : 'pending',
        finishedAt: dead ? now : null,
        nextAttemptAt: new Date(now.getTime() + (delay ?? 0) * 1000),
      }),
    );
    return dead ? 'dead' : 'retry';
  }
}

/** Notification dans l'application (rendez-vous pris, tâche échue). */
export const notificationsConsumer: ConsumerHandler = {
  tx: async (tx, orgId, e) => {
    const data = e.data as { taskId?: string };
    let userId: string | null | undefined;
    let title: string;
    let link: string;
    if (e.type === 'task.due' && data.taskId) {
      const [task] = await tx.select().from(schema.tasks).where(eq(schema.tasks.id, data.taskId));
      if (!task || task.status !== 'open') return;
      userId = task.assigneeUserId;
      title = `Tâche échue : ${task.title}`;
      link = '/tasks';
    } else if (e.type === 'meeting.booked' && e.subjectId) {
      const [p] = await tx
        .select({ owner: schema.prospects.ownerUserId })
        .from(schema.prospects)
        .where(eq(schema.prospects.id, e.subjectId));
      userId = p?.owner;
      title = 'Rendez-vous pris par un prospect';
      link = `/prospects/${e.subjectId}`;
    } else return;
    if (userId)
      await tx
        .insert(schema.notifications)
        .values({ organizationId: orgId, userId, title: title.slice(0, 200), link });
  },
};
