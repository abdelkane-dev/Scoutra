import { rulesetsFor } from '@scoutra/compliance';
import {
  and,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  retentionOrganizations,
  schema,
  sql,
  withTenant,
  writeAudit,
  type Database,
  type Transaction,
} from '@scoutra/db';

/**
 * Purge par durée de conservation (garde-fou juridique) : un prospect LIVRÉ est supprimé, avec
 * ses coordonnées, preuves, messages, historique et tâches (cascade), une fois dépassée la durée
 * la plus courte des règles du pays du prospect et du pays de l'organisation, comptée depuis la
 * livraison ou la dernière réponse du prospect. Un candidat jamais livré (écarté) est supprimé
 * après 90 jours. Les crédits, coûts et journaux (identifiants seulement) sont conservés.
 */
export const UNDELIVERED_RETENTION_DAYS = 90;
const DAY = 86_400_000;
const BATCH = 500;
/** Campagnes encore actives : leurs prospects ne sont pas touchés. */
const ACTIVE = ['interpreting', 'running', 'cancelling'] as const;
/** Une pause protège un temps seulement : au-delà, la conservation s'applique (revue, M2). */
export const PAUSE_PROTECTION_DAYS = 30;

export function retentionDaysFor(recipientCountry: string, senderCountry: string): number {
  return Math.min(
    ...[...rulesetsFor(recipientCountry).sets, ...rulesetsFor(senderCountry).sets].map(
      (r) => r.retentionDays,
    ),
  );
}

async function remove(tx: Transaction, ids: string[]) {
  for (let i = 0; i < ids.length; i += BATCH) {
    const slice = ids.slice(i, i + BATCH);
    await tx.delete(schema.notifications).where(
      inArray(
        schema.notifications.link,
        slice.map((id) => `/prospects/${id}`),
      ),
    );
    await tx.delete(schema.prospects).where(inArray(schema.prospects.id, slice));
  }
}

export async function purgeOrganization(
  tx: Transaction,
  orgId: string,
  now = new Date(),
): Promise<{ delivered: number; undelivered: number }> {
  const [org] = await tx
    .select({ country: schema.organizations.countryCode })
    .from(schema.organizations)
    .where(eq(schema.organizations.id, orgId));
  if (!org) return { delivered: 0, undelivered: 0 };
  const p = schema.prospects;
  const pausedSince = new Date(now.getTime() - PAUSE_PROTECTION_DAYS * DAY).toISOString();
  const idle = sql`not exists (select 1 from ${schema.campaigns} c where c.id = ${p.campaignId}
    and (c.status in ${[...ACTIVE]}
      or (c.status = 'paused' and c.updated_at > ${pausedSince}::timestamptz)))`;

  const countries = await tx
    .selectDistinct({ country: p.countryCode })
    .from(p)
    .where(isNotNull(p.deliveredAt));
  const delivered: string[] = [];
  const byRule: Record<string, number> = {};
  for (const { country } of countries) {
    const days = retentionDaysFor(country, org.country);
    const limit = new Date(now.getTime() - days * DAY);
    const rows = await tx
      .select({ id: p.id })
      .from(p)
      .where(
        and(
          eq(p.countryCode, country),
          lt(p.deliveredAt, limit),
          idle,
          sql`not exists (select 1 from ${schema.messages} m where m.prospect_id = ${p.id}
            and m.replied_at >= ${limit.toISOString()}::timestamptz)`,
        ),
      );
    if (rows.length) byRule[`${country}:${days}`] = rows.length;
    delivered.push(...rows.map((r) => r.id));
  }
  const stale = await tx
    .select({ id: p.id })
    .from(p)
    .where(
      and(
        isNull(p.deliveredAt),
        lt(p.createdAt, new Date(now.getTime() - UNDELIVERED_RETENTION_DAYS * DAY)),
        idle,
      ),
    );
  const undelivered = stale.map((r) => r.id);
  await remove(tx, [...delivered, ...undelivered]);
  if (delivered.length || undelivered.length)
    await writeAudit(tx, {
      orgId,
      actorType: 'system',
      action: 'compliance.retention_purged',
      targetType: 'organization',
      targetId: orgId,
      metadata: {
        delivered: delivered.length,
        undelivered: undelivered.length,
        byCountryAndDays: byRule,
      },
    });
  return { delivered: delivered.length, undelivered: undelivered.length };
}

/** Balayage de toutes les organisations concernées ; l'échec d'une ne bloque pas les autres. */
export async function purgeExpired(db: Database, now = new Date()) {
  const total = { organizations: 0, delivered: 0, undelivered: 0, failed: 0 };
  for (const orgId of await retentionOrganizations(db)) {
    try {
      const r = await withTenant(db, { orgId }, (tx) => purgeOrganization(tx, orgId, now));
      if (r.delivered || r.undelivered) total.organizations++;
      total.delivered += r.delivered;
      total.undelivered += r.undelivered;
    } catch {
      total.failed++;
    }
  }
  return total;
}
