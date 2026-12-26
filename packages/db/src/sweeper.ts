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
