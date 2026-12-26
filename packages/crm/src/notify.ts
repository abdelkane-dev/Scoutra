import { timingSafeEqual } from 'node:crypto';
import { can } from '@scoutra/auth/access';
import { keyedHash } from '@scoutra/crypto';
import { and, eq, gt, lte, ne, or, isNull, schema, sql, type Transaction } from '@scoutra/db';
import { memberNames } from './activity';

/**
 * Emails de notification (option de chaque membre, désactivée par défaut) : tâche arrivée à
 * échéance, réponse enregistrée par un collègue sur mon prospect, recherche terminée. Un seul
 * email regroupé par passage, avec des compteurs : aucune donnée de prospect ne sort par email.
 */
export interface NotificationCounts {
  tasksDue: number;
  replies: number;
  campaignsDone: number;
}
export interface PendingDigest {
  email: string;
  counts: NotificationCounts;
  /** À écrire avec `markNotified` APRÈS un envoi réussi. */
  until: Date;
}

/** On ne remonte jamais plus loin (worker arrêté longtemps : pas d'avalanche). */
const MAX_LOOKBACK_MS = 24 * 3_600_000;
/** Délai minimal entre deux emails à la même personne. */
export const MIN_EMAIL_INTERVAL_MS = 15 * 60_000;

export async function collectDigest(
  tx: Transaction,
  userId: string,
  now = new Date(),
): Promise<PendingDigest | null> {
  const pref = schema.notificationPreferences;
  const [p] = await tx.select().from(pref).where(eq(pref.userId, userId));
  if (!p || (!p.taskDue && !p.reply && !p.campaignDone)) return null;
  if (now.getTime() - p.checkedAt.getTime() < MIN_EMAIL_INTERVAL_MS) return null;
  const [org] = await tx
    .select({ suspendedAt: schema.organizations.suspendedAt })
    .from(schema.organizations);
  const member = (await memberNames(tx)).get(userId);
  if (!org || org.suspendedAt || !member || !can(member.role, 'prospect:read')) return null;
  const since = new Date(Math.max(p.checkedAt.getTime(), now.getTime() - MAX_LOOKBACK_MS));
  const n = { n: sql<number>`count(*)::int` };
  const t = schema.tasks;
  const [tasks] = p.taskDue
    ? await tx
        .select(n)
        .from(t)
        .where(
          and(
            eq(t.assigneeUserId, userId),
            eq(t.status, 'open'),
            gt(t.dueAt, since),
            lte(t.dueAt, now),
          ),
        )
    : [{ n: 0 }];
  const a = schema.prospectActivities;
  const [replies] = p.reply
    ? await tx
        .select(n)
        .from(a)
        .innerJoin(schema.prospects, eq(schema.prospects.id, a.prospectId))
        .where(
          and(
            eq(a.type, 'reply_logged'),
            eq(schema.prospects.ownerUserId, userId),
            or(isNull(a.actorUserId), ne(a.actorUserId, userId)),
            gt(a.createdAt, since),
            lte(a.createdAt, now),
          ),
        )
    : [{ n: 0 }];
  const c = schema.campaigns;
  const [campaigns] = p.campaignDone
    ? await tx
        .select(n)
        .from(c)
        .where(
          and(
            eq(c.createdBy, userId),
            eq(c.status, 'completed'),
            gt(c.finishedAt, since),
            lte(c.finishedAt, now),
          ),
        )
    : [{ n: 0 }];
  const counts = {
    tasksDue: tasks?.n ?? 0,
    replies: replies?.n ?? 0,
    campaignsDone: campaigns?.n ?? 0,
  };
  if (!counts.tasksDue && !counts.replies && !counts.campaignsDone) return null;
  const res = await tx.execute<{ email: string | null }>(
    sql`select app_member_email(${userId}::uuid) as email`,
  );
  const email = res.rows[0]?.email;
  return email ? { email, counts, until: now } : null;
}

export async function markNotified(tx: Transaction, userId: string, until: Date): Promise<void> {
  await tx
    .update(schema.notificationPreferences)
    .set({ checkedAt: until })
    .where(eq(schema.notificationPreferences.userId, userId));
}

export interface PreferenceInput {
  taskDue: boolean;
  reply: boolean;
  campaignDone: boolean;
}

export async function getPreferences(tx: Transaction, userId: string): Promise<PreferenceInput> {
  const pref = schema.notificationPreferences;
  const [p] = await tx.select().from(pref).where(eq(pref.userId, userId));
  return {
    taskDue: p?.taskDue ?? false,
    reply: p?.reply ?? false,
    campaignDone: p?.campaignDone ?? false,
  };
}

/** Enregistre les préférences ; seuls les événements POSTÉRIEURS à l'activation sont signalés. */
export async function setPreferences(
  tx: Transaction,
  orgId: string,
  userId: string,
  input: PreferenceInput,
): Promise<PreferenceInput> {
  const now = new Date();
  await tx
    .insert(schema.notificationPreferences)
    .values({ organizationId: orgId, userId, ...input, checkedAt: now })
    .onConflictDoUpdate({
      target: [
        schema.notificationPreferences.organizationId,
        schema.notificationPreferences.userId,
      ],
      set: { ...input, checkedAt: now, updatedAt: now },
    });
  return input;
}

/** Jeton de désinscription : signé (HMAC), ne permet QUE de couper les emails. */
export function unsubscribeToken(orgId: string, userId: string, hashKey: Buffer): string {
  const body = `${orgId}.${userId}`;
  return `${body}.${keyedHash(body, hashKey, 'email-unsubscribe')}`;
}

export function readUnsubscribeToken(
  token: string,
  hashKey: Buffer,
): { orgId: string; userId: string } | null {
  const [orgId, userId, sig, extra] = token.split('.');
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  if (!orgId || !userId || !sig || extra !== undefined) return null;
  if (!uuid.test(orgId) || !uuid.test(userId)) return null;
  const expected = unsubscribeToken(orgId, userId, hashKey).split('.')[2]!;
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b) ? { orgId, userId } : null;
}
