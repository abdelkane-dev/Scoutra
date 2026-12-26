import 'server-only';
import { headers } from 'next/headers';
import { AppError, type OrgRole } from '@scoutra/core';
import { decideAccess, isOrgRole, isPlatformOperator, type Action } from '@scoutra/auth';
import { count, eq, schema, withTenant } from '@scoutra/db';
import { getAuth } from './auth';
import { appDb } from './db';
import { getEnv } from './env';
import { licenseStateFor, type LicenseState } from './license';

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  /** Second facteur vérifié pour la session courante. */
  mfaVerified: boolean;
  /** Rôle plateforme (console opérateur, mode SaaS). */
  platformRole: string | null;
}

export interface OrgContext {
  user: SessionUser;
  orgId: string;
  role: OrgRole;
  license: LicenseState;
  /** Organisation suspendue par un opérateur (visible seulement avec `allowSuspended`). */
  suspended: boolean;
  org: {
    countryCode: string;
    accountType: string | null;
    sectors: string[];
    websiteDomain: string | null;
  };
}

/** Session courante ou null (cookies HttpOnly lus côté serveur). */
export async function getSession() {
  return getAuth().api.getSession({ headers: await headers() });
}

export async function requireSession() {
  const s = await getSession();
  if (!s) throw new AppError('unauthenticated');
  return s;
}

export function toUser(
  u: {
    id: string;
    email: string;
    name: string;
    emailVerified: boolean;
    twoFactorEnabled?: boolean | null;
    platformRole?: string | null;
  },
  session: { mfaVerifiedAt?: Date | string | null },
): SessionUser {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    emailVerified: u.emailVerified,
    twoFactorEnabled: !!u.twoFactorEnabled,
    mfaVerified: !!u.twoFactorEnabled && !!session.mfaVerifiedAt,
    platformRole: u.platformRole ?? null,
  };
}

/**
 * Contrôle d'accès CENTRALISÉ pour toute donnée d'organisation (E2) :
 * 1. session valide (puis organisation non suspendue) ;
 * 2. organisation ACTIVE issue de la session (jamais du corps de requête ni de l'URL) ;
 * 3. rôle relu en base (adhésion vérifiée sous RLS), jamais pris du client ;
 * 4. matrice `can(rôle, action)` à refus par défaut ;
 * 5. 2FA obligatoire pour les actions sensibles des owners/admins (code two_factor_required) ;
 * 6. licence : en lecture seule, seules les actions de lecture/export passent.
 */
export async function requireOrgAccess(
  action: Action,
  opts: { allowSuspended?: boolean } = {},
): Promise<OrgContext> {
  const s = await requireSession();
  const orgId = s.session.activeOrganizationId;
  if (!orgId) throw new AppError('forbidden', 'no_active_organization');
  const user = toUser(s.user, s.session);
  const db = await appDb();

  const found = await withTenant(db, { orgId, userId: user.id }, async (tx) => {
    const [org] = await tx
      .select({
        id: schema.organizations.id,
        countryCode: schema.organizations.countryCode,
        accountType: schema.organizations.accountType,
        sectors: schema.organizations.sectors,
        websiteDomain: schema.organizations.websiteDomain,
        suspendedAt: schema.organizations.suspendedAt,
      })
      .from(schema.organizations);
    const [member] = await tx
      .select({ role: schema.members.role })
      .from(schema.members)
      .where(eq(schema.members.userId, user.id));
    const [{ n } = { n: 0 }] = await tx.select({ n: count() }).from(schema.members);
    return { org, role: member?.role, members: n };
  });

  if (!found.org || found.org.id !== orgId || !isOrgRole(found.role))
    throw new AppError('forbidden');
  const suspended = found.org.suspendedAt !== null;
  if (suspended && !opts.allowSuspended) throw new AppError('organization_suspended');

  const license = licenseStateFor(found.org, found.members);
  const decision = decideAccess({
    role: found.role,
    action,
    // Une session sans code vérifié ne vaut pas 2FA pour les actions sensibles.
    twoFactorEnabled: user.mfaVerified,
    enforceTwoFactor: getEnv().SCOUTRA_ENFORCE_ADMIN_2FA,
    licenseStatus: license.status,
  });
  if (!decision.ok) throw new AppError(decision.reason);

  const { countryCode, accountType, sectors, websiteDomain } = found.org;
  return {
    user,
    orgId,
    role: found.role,
    license,
    suspended,
    org: { countryCode, accountType, sectors, websiteDomain },
  };
}

/**
 * Console opérateur (mode SaaS uniquement) : utilisateur `platform_role = 'operator'` avec 2FA
 * OBLIGATOIRE (quel que soit SCOUTRA_ENFORCE_ADMIN_2FA). En mode licence la console n'existe pas
 * (404). Les fonctions SQL revérifient tout (et refusent un compte à connexion sociale).
 */
export async function requireOperator(): Promise<SessionUser> {
  if (getEnv().SCOUTRA_MODE !== 'saas') throw new AppError('not_found');
  const s = await requireSession();
  const user = toUser(s.user, s.session);
  if (!isPlatformOperator(user.platformRole, 'saas')) throw new AppError('forbidden');
  if (!user.mfaVerified) throw new AppError('two_factor_required');
  return user;
}
