import { AppError } from '@scoutra/core';
import { eq, sql } from 'drizzle-orm';
import { writeAudit } from './audit';
import type { Database, Transaction } from './client';
import { organizations } from './schema';
import { withTenant } from './tenant';
import { grantCredits, walletBalanceMc } from './wallet';

/**
 * Console opérateur (mode SaaS) : SEUL accès inter-organisations de l'application, par des
 * fonctions SQL SECURITY DEFINER qui revérifient elles-mêmes l'opérateur (rôle plateforme, 2FA,
 * compte à mot de passe). Aucune politique RLS n'est élargie pour le rôle applicatif.
 */
type Executor = Pick<Database | Transaction, 'execute'>;

/** Refus « opérateur requis » levé par les fonctions SQL : 403, jamais 500 (revue, B3). */
async function one<T>(db: Executor, query: ReturnType<typeof sql>): Promise<T> {
  try {
    const res = await db.execute<{ r: T }>(query);
    return res.rows[0]!.r;
  } catch (e) {
    const err = e as { code?: unknown; cause?: { code?: unknown } };
    if (err.code === '42501' || err.cause?.code === '42501') throw new AppError('forbidden');
    throw e;
  }
}

export function operatorRecord(
  db: Executor,
  operatorId: string,
  action: string,
  orgId: string | null,
  metadata: Record<string, unknown> = {},
) {
  return one<unknown>(
    db,
    sql`select app_operator_record(${operatorId}::uuid, ${action}, ${orgId}::uuid, ${JSON.stringify(metadata)}::jsonb) as r`,
  );
}

export function operatorOrganizations(
  db: Executor,
  operatorId: string,
  o: { q?: string; limit: number; offset: number },
) {
  return one<{ total: number; items: Record<string, unknown>[] }>(
    db,
    sql`select app_operator_organizations(${operatorId}::uuid, ${o.q ?? null}::text, ${o.limit}::int, ${o.offset}::int) as r`,
  );
}

export function operatorOrganization(db: Executor, operatorId: string, orgId: string) {
  return one<Record<string, unknown> | null>(
    db,
    sql`select app_operator_organization(${operatorId}::uuid, ${orgId}::uuid) as r`,
  );
}

export function operatorSetSuspension(
  db: Executor,
  operatorId: string,
  orgId: string,
  suspend: boolean,
  reason: string,
) {
  return one<'ok' | 'unchanged' | 'not_found' | 'own_organization'>(
    db,
    sql`select app_operator_set_suspension(${operatorId}::uuid, ${orgId}::uuid, ${suspend}::boolean, ${reason}::text) as r`,
  );
}

export function operatorHealth(db: Executor, operatorId: string) {
  return one<Record<string, unknown>>(
    db,
    sql`select app_operator_health(${operatorId}::uuid) as r`,
  );
}

export function operatorAudit(
  db: Executor,
  operatorId: string,
  o: { before?: number; limit: number },
) {
  return one<{ id: number }[]>(
    db,
    sql`select app_operator_audit(${operatorId}::uuid, ${o.before ?? null}::bigint, ${o.limit}::int) as r`,
  );
}

/**
 * Pose ou retire le rôle plateforme « operator » (rôle PROPRIÉTAIRE uniquement : le déclencheur
 * refuse scoutra_app et scoutra_auth). Utilisé par la commande `pnpm operator:grant`.
 */
export async function setPlatformOperator(
  migrator: Database,
  email: string,
  grant: boolean,
): Promise<{ userId: string; twoFactorEnabled: boolean; socialAccounts: number } | null> {
  return migrator.transaction(async (tx) => {
    const res = await tx.execute<{ id: string; two_factor_enabled: boolean | null }>(
      sql`update users set platform_role = ${grant ? 'operator' : null}
           where lower(email) = lower(${email}) returning id, two_factor_enabled`,
    );
    const u = res.rows[0];
    if (!u) return null;
    // Promotion : les sessions ouvertes avant sont révoquées (nouvelle connexion avec code).
    if (grant) await tx.execute(sql`delete from sessions where user_id = ${u.id}::uuid`);
    const social = await tx.execute<{ n: number }>(
      sql`select count(*)::int as n from accounts where user_id = ${u.id}::uuid and provider_id <> 'credential'`,
    );
    await tx.execute(
      sql`insert into operator_audit_log (operator_user_id, action, metadata)
          values (${u.id}::uuid, ${grant ? 'operator.granted' : 'operator.revoked'}, '{"via":"cli"}'::jsonb)`,
    );
    return {
      userId: u.id,
      twoFactorEnabled: !!u.two_factor_enabled,
      socialAccounts: social.rows[0]?.n ?? 0,
    };
  });
}

/**
 * Octroi de crédits par un opérateur : écrit DANS l'organisation visée (withTenant, RLS), grand
 * livre + audit de l'organisation + journal opérateur, dans une seule transaction. La dernière
 * écriture vérifie l'opérateur en base : un refus annule tout.
 */
export async function grantOperatorCredits(
  db: Database,
  g: {
    operatorId: string;
    orgId: string;
    credits: number;
    reason: string;
    requestId: string;
    expiresAt: Date;
  },
): Promise<{ granted: boolean; balanceMc: number }> {
  return withTenant(db, { orgId: g.orgId, userId: g.operatorId }, async (tx) => {
    const [org] = await tx
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.id, g.orgId));
    if (!org) throw new AppError('not_found');
    const amountMc = g.credits * 1000;
    const granted = await grantCredits(tx, {
      orgId: g.orgId,
      origin: 'adjustment',
      amountMc,
      expiresAt: g.expiresAt,
      ref: `operator:${g.requestId}`,
    });
    // Refus si l'opérateur est membre ou dépasse son plafond journalier : annule l'octroi.
    if (granted) {
      const check = await one<'ok' | 'own_organization' | 'daily_cap'>(
        tx,
        sql`select app_operator_check_grant(${g.operatorId}::uuid, ${g.orgId}::uuid, ${g.credits}::int) as r`,
      );
      if (check === 'own_organization')
        throw new AppError('conflict', 'organisation de l’opérateur');
      if (check === 'daily_cap')
        throw new AppError('quota_exceeded', 'plafond journalier d’octroi');
    }
    await operatorRecord(tx, g.operatorId, 'credits.granted', g.orgId, {
      credits: g.credits,
      reason: g.reason,
      applied: granted,
    });
    if (granted)
      await writeAudit(tx, {
        orgId: g.orgId,
        actorType: 'user',
        actorUserId: g.operatorId,
        action: 'operator.credits_granted',
        targetType: 'organization',
        targetId: g.orgId,
        metadata: { credits: g.credits, reason: g.reason },
      });
    return { granted, balanceMc: await walletBalanceMc(tx, g.orgId) };
  });
}

/** Contrôles d'une attribution de formule : organisation propre, plafond journalier. */
export function operatorCheckPlan(
  db: Executor,
  operatorId: string,
  orgId: string,
  credits: number,
) {
  return one<'ok' | 'own_organization' | 'daily_cap'>(
    db,
    sql`select app_operator_check_plan(${operatorId}::uuid, ${orgId}::uuid, ${credits}::int) as r`,
  );
}

/** Qualité des données, agrégée par pays (aucune organisation ni donnée personnelle). */
export function operatorQuality(db: Executor, operatorId: string) {
  return one<
    {
      country: string;
      contacts: number;
      verified: number;
      probable: number;
      invalid: number;
      bounces: number;
      judged: number;
      correct: number;
    }[]
  >(db, sql`select app_operator_quality(${operatorId}::uuid) as r`);
}
