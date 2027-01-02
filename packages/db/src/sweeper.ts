import { sql } from 'drizzle-orm';
import type { Database } from './client';

/**
 * Campagnes actives sans activité depuis 5 min, toutes organisations (fonction SQL SECURITY
 * DEFINER qui ne renvoie que des identifiants). Le worker relance alors la vérification de
 * clôture DANS l'organisation de chaque campagne (revue étape 2, constat 16).
 */
export async function staleCampaigns(
  db: Database,
): Promise<{ organizationId: string; campaignId: string }[]> {
  const res = await db.execute<{ organization_id: string; campaign_id: string }>(
    sql`select organization_id, campaign_id from app_stale_campaigns()`,
  );
  return res.rows.map((r) => ({ organizationId: r.organization_id, campaignId: r.campaign_id }));
}

/** Organisations qui ont peut-être des prospects au-delà de la durée de conservation. */
export async function retentionOrganizations(db: Database): Promise<string[]> {
  const res = await db.execute<{ organization_id: string }>(
    sql`select organization_id from app_retention_orgs()`,
  );
  return res.rows.map((r) => r.organization_id);
}

/** Membres ayant activé au moins un email de notification (identifiants seulement). */
export async function notificationTargets(
  db: Database,
): Promise<{ organizationId: string; userId: string }[]> {
  const res = await db.execute<{ organization_id: string; user_id: string }>(
    sql`select organization_id, user_id from app_notification_targets()`,
  );
  return res.rows.map((r) => ({ organizationId: r.organization_id, userId: r.user_id }));
}

/** Organisations ayant des fiches issues de sources non stockables, pas encore purgées. */
export async function rightsPurgeOrgs(db: Database, sources: string[]): Promise<string[]> {
  const res = await db.execute<{ organization_id: string }>(
    sql`select organization_id from app_rights_purge_orgs(${sql.param(sources)}::text[])`,
  );
  return res.rows.map((r) => r.organization_id);
}

/** Organisations ayant des secrets chiffrés avec une autre version de la clé maître. */
export async function rewrapOrgs(db: Database, version: number): Promise<string[]> {
  const res = await db.execute<{ organization_id: string }>(
    sql`select organization_id from app_rewrap_orgs(${version})`,
  );
  return res.rows.map((r) => r.organization_id);
}

export interface ApiTokenRecord {
  orgId: string;
  tokenId: string;
  createdBy: string;
  role: string | null;
  scopes: string[];
  ratePerMinute: number;
  expiresAt: Date | null;
  revokedAt: Date | null;
  suspended: boolean;
  countryCode: string;
}

/** Clé d'API par empreinte exacte (avant de connaître l'organisation). */
export async function apiTokenByHash(db: Database, hash: string): Promise<ApiTokenRecord | null> {
  const res = await db.execute<Record<string, unknown>>(sql`select * from app_api_token(${hash})`);
  const r = res.rows[0];
  if (!r) return null;
  return {
    orgId: r.organization_id as string,
    tokenId: r.token_id as string,
    createdBy: r.created_by as string,
    role: (r.role as string | null) ?? null,
    scopes: r.scopes as string[],
    ratePerMinute: Number(r.rate_per_minute),
    expiresAt: r.expires_at ? new Date(r.expires_at as string) : null,
    revokedAt: r.revoked_at ? new Date(r.revoked_at as string) : null,
    suspended: r.suspended === true,
    countryCode: r.country_code as string,
  };
}

export async function dueWebhookDeliveries(
  db: Database,
): Promise<{ organizationId: string; deliveryId: string }[]> {
  const res = await db.execute<{ organization_id: string; delivery_id: string }>(
    sql`select organization_id, delivery_id from app_due_webhook_deliveries()`,
  );
  return res.rows.map((r) => ({ organizationId: r.organization_id, deliveryId: r.delivery_id }));
}

export async function dueMissions(
  db: Database,
): Promise<{ organizationId: string; missionId: string }[]> {
  const res = await db.execute<{ organization_id: string; mission_id: string }>(
    sql`select organization_id, mission_id from app_due_missions()`,
  );
  return res.rows.map((r) => ({ organizationId: r.organization_id, missionId: r.mission_id }));
}

/** Organisations ayant des traitements en masse expirés. */
export async function expiredBulkOrgs(db: Database, days: number): Promise<string[]> {
  const res = await db.execute<{ organization_id: string }>(
    sql`select organization_id from app_expired_bulk_orgs(${days})`,
  );
  return res.rows.map((r) => r.organization_id);
}

export async function dueEventDeliveries(
  db: Database,
): Promise<{ organizationId: string; deliveryId: string }[]> {
  const res = await db.execute<{ organization_id: string; delivery_id: string }>(
    sql`select organization_id, delivery_id from app_due_event_deliveries()`,
  );
  return res.rows.map((r) => ({ organizationId: r.organization_id, deliveryId: r.delivery_id }));
}

export async function dueTasks(
  db: Database,
): Promise<{ organizationId: string; taskId: string }[]> {
  const res = await db.execute<{ organization_id: string; task_id: string }>(
    sql`select organization_id, task_id from app_due_tasks()`,
  );
  return res.rows.map((r) => ({ organizationId: r.organization_id, taskId: r.task_id }));
}

/** Journal des événements : suppression au-delà de la durée de conservation. */
export async function purgeDomainEvents(db: Database, days = 90): Promise<number> {
  const res = await db.execute<{ n: string }>(sql`select app_purge_domain_events(${days}) as n`);
  return Number(res.rows[0]?.n ?? 0);
}

/** Organisations ayant des numéros de téléphone (migration de normalisation). */
export async function phoneContactOrgs(db: Database): Promise<string[]> {
  const res = await db.execute<{ organization_id: string }>(
    sql`select organization_id from app_phone_contact_orgs()`,
  );
  return res.rows.map((r) => r.organization_id);
}

/** Organisations dont la période mensuelle d'un abonnement hors ligne est terminée. */
export async function dueManualRenewals(db: Database): Promise<string[]> {
  const res = await db.execute<{ organization_id: string }>(
    sql`select organization_id from app_due_manual_renewals()`,
  );
  return res.rows.map((r) => r.organization_id);
}
