import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { organization, twoFactor } from 'better-auth/plugins';
import { BETTER_AUTH_ROLES } from './roles';
import { isDisposableEmail, isoCountrySchema, type OrgRole } from '@scoutra/core';
import { sha256Hex } from '@scoutra/crypto';
import type { WebEnv } from '@scoutra/config';
import type { Database } from '@scoutra/db';
import { and, count, eq, gt, isNull, schema, sql } from '@scoutra/db';
import {
  assignableRoles,
  can,
  canManageMember,
  isOrgRole,
  requiresTwoFactor,
  type Action,
} from './access';
import type { EmailSender } from './email';
import { hashPassword, verifyPassword } from './password';
import { createPasswordCheck, type PasswordCheck } from './pwned';
import { createSecurityLog } from './security';
import { claimTrial } from './trial';

/**
 * Chemins qui peuvent ouvrir une session pour un compte protégé par la 2FA (revue opérateur
 * C1/H1). TOUT autre chemin est refusé : connexion Google (redirection ou idToken), connexion
 * automatique après vérification d'email, et tout futur mode (lien magique, impersonation…).
 * `/sign-in/email` : le plugin 2FA supprime aussitôt la session et exige le code.
 */
const TOTP_PATHS = new Set(['/two-factor/verify-totp', '/two-factor/verify-backup-code']);
const PASSWORD_PATHS = new Set(['/sign-in/email', '/change-password']);

/** Actions de Better Auth sensibles : exigent une session où le second facteur a été vérifié. */
const SENSITIVE_ORG_PATHS = new Set([
  '/organization/update',
  '/organization/delete',
  '/organization/invite-member',
  '/organization/cancel-invitation',
  '/organization/remove-member',
  '/organization/update-member-role',
]);

export interface CreateAuthOptions {
  /** Tests : remplace la vérification du jeton Google. */
  googleOverrides?: Record<string, unknown>;
  env: WebEnv;
  /** Connexion avec le rôle scoutra_auth (tables d'identité uniquement). */
  authDb: Database;
  email: EmailSender;
  /** Tests : remplace la vérification des mots de passe compromis. */
  passwordCheck?: PasswordCheck;
}

/** Chemins qui fixent un mot de passe : champ à contrôler. */
const PASSWORD_FIELDS: Record<string, 'password' | 'newPassword'> = {
  '/sign-up/email': 'password',
  '/reset-password': 'newPassword',
  '/change-password': 'newPassword',
};

/** Événements journalisés après un appel réussi (audit M3). */
const ACCOUNT_EVENTS: Record<string, string> = {
  '/sign-up/email': 'account.created',
  '/change-password': 'password.changed',
  '/reset-password': 'password.reset',
  '/request-password-reset': 'password.reset_requested',
  '/two-factor/disable': 'two_factor.disabled',
  '/two-factor/verify-totp': 'two_factor.verified',
  '/two-factor/verify-backup-code': 'two_factor.backup_code_used',
  '/sign-out': 'sign_out',
  '/revoke-sessions': 'sessions.revoked',
};

const HOUR = 3600;
/** Limite par compte (en plus de la limite par IP) : tentatives de connexion par email. */
export const SIGN_IN_PER_EMAIL = { max: 10, windowMs: 15 * 60 * 1000 } as const;

function deny(
  message:
    'forbidden' | 'two_factor_required' | 'organization_suspended' | 'country_change_forbidden',
): never {
  throw new APIError('FORBIDDEN', { message });
}

export function createAuth({
  env,
  authDb,
  email,
  googleOverrides,
  passwordCheck,
}: CreateAuthOptions) {
  const compromised =
    passwordCheck ?? createPasswordCheck({ hibp: env.SCOUTRA_PWNED_PASSWORDS_CHECK !== false });
  const securityLog = createSecurityLog(authDb, env.BETTER_AUTH_SECRET);
  const client = (headers: Headers | undefined) => ({
    ip: headers?.get(env.SCOUTRA_CLIENT_IP_HEADER)?.split(',').at(-1)?.trim(),
    userAgent: headers?.get('user-agent'),
  });
  const production = env.NODE_ENV === 'production';
  const trustedOrigins = [
    env.BETTER_AUTH_URL,
    ...(env.SCOUTRA_TRUSTED_ORIGINS?.split(',')
      .map((o) => o.trim())
      .filter(Boolean) ?? []),
  ];

  /** Rôle et 2FA de l'acteur, relus en base (jamais pris de la requête). */
  async function actor(
    orgId: string,
    userId: string,
  ): Promise<{ role: OrgRole | null; twoFactor: boolean }> {
    const [row] = await authDb
      .select({ role: schema.members.role, twoFactor: schema.users.twoFactorEnabled })
      .from(schema.members)
      .innerJoin(schema.users, eq(schema.users.id, schema.members.userId))
      .where(and(eq(schema.members.organizationId, orgId), eq(schema.members.userId, userId)))
      .limit(1);
    return { role: isOrgRole(row?.role) ? row.role : null, twoFactor: !!row?.twoFactor };
  }

  /** Même matrice que les routes métier (access.ts) pour les routes /organization/* de Better Auth. */
  async function authorize(orgId: string, userId: string, action: Action): Promise<OrgRole> {
    await assertNotSuspended(orgId);
    const a = await actor(orgId, userId);
    if (!a.role || !can(a.role, action)) deny('forbidden');
    if (env.SCOUTRA_ENFORCE_ADMIN_2FA && requiresTwoFactor(a.role, action) && !a.twoFactor) {
      deny('two_factor_required');
    }
    return a.role;
  }

  async function isSoloPlan(orgId: string): Promise<boolean> {
    const res = await authDb.execute<{ solo: boolean }>(
      sql`select app_org_is_free(${orgId}::uuid) as solo`,
    );
    return res.rows[0]?.solo === true;
  }

  async function assertNotSuspended(orgId: string): Promise<void> {
    const [org] = await authDb
      .select({ suspendedAt: schema.organizations.suspendedAt })
      .from(schema.organizations)
      .where(eq(schema.organizations.id, orgId))
      .limit(1);
    if (org?.suspendedAt) deny('organization_suspended');
  }

  /**
   * Routes /organization/* : organisation non suspendue (y compris accepter, annuler, quitter) et,
   * pour les actions sensibles d'un compte 2FA, second facteur vérifié sur la session.
   */
  async function guardOrganization(ctx: Parameters<Parameters<typeof createAuthMiddleware>[0]>[0]) {
    if (!ctx.path.startsWith('/organization/') || ctx.path === '/organization/create') return;
    const session = await getSessionFromCtx(ctx);
    if (!session) return; // Better Auth répondra « non authentifié »
    const body = (ctx.body ?? {}) as { organizationId?: unknown; invitationId?: unknown };
    if (
      env.SCOUTRA_ENFORCE_ADMIN_2FA &&
      SENSITIVE_ORG_PATHS.has(ctx.path) &&
      (session.user as { twoFactorEnabled?: boolean }).twoFactorEnabled &&
      !(session.session as { mfaVerifiedAt?: Date | null }).mfaVerifiedAt
    )
      deny('two_factor_required');
    if (ctx.path === '/organization/set-active') return; // voir l'écran « suspendue »
    let orgId: unknown = body.organizationId ?? session.session.activeOrganizationId;
    if (typeof body.invitationId === 'string' && /^[0-9a-f-]{36}$/i.test(body.invitationId)) {
      const [inv] = await authDb
        .select({ orgId: schema.invitations.organizationId })
        .from(schema.invitations)
        .where(eq(schema.invitations.id, body.invitationId))
        .limit(1);
      orgId = inv?.orgId ?? orgId;
    }
    if (ctx.method === 'GET') return;
    if (typeof orgId === 'string' && /^[0-9a-f-]{36}$/i.test(orgId))
      await assertNotSuspended(orgId);
  }

  /** Compteur atomique par email (table rate_limits de Better Auth), indépendant de l'IP. */
  async function hitEmailLimit(email: string): Promise<boolean> {
    const key = `sign-in-email:${sha256Hex(email.trim().toLowerCase())}`;
    const now = Date.now();
    const cutoff = now - SIGN_IN_PER_EMAIL.windowMs;
    const res = await authDb.execute<{ count: number }>(sql`
      insert into rate_limits (key, count, last_request) values (${key}, 1, ${now})
      on conflict (key) do update set
        count = case when rate_limits.last_request < ${cutoff} then 1 else rate_limits.count + 1 end,
        last_request = case when rate_limits.last_request < ${cutoff} then ${now} else rate_limits.last_request end
      returning count`);
    return Number(res.rows[0]?.count ?? 0) > SIGN_IN_PER_EMAIL.max;
  }

  /** Membre ciblé (par id ou email) dans l'organisation, relu en base. */
  async function targetMember(orgId: string, idOrEmail: string) {
    const byId = /^[0-9a-f-]{36}$/i.test(idOrEmail);
    const [row] = await authDb
      .select({ role: schema.members.role, userId: schema.members.userId })
      .from(schema.members)
      .innerJoin(schema.users, eq(schema.users.id, schema.members.userId))
      .where(
        and(
          eq(schema.members.organizationId, orgId),
          byId
            ? eq(schema.members.id, idOrEmail)
            : eq(sql`lower(${schema.users.email})`, idOrEmail.toLowerCase()),
        ),
      )
      .limit(1);
    return row;
  }

  /**
   * Changement de rôle et retrait de membre : les hooks de Better Auth reçoivent l'utilisateur
   * CIBLÉ, pas l'acteur. Le contrôle est donc fait ici, avant le traitement, avec la session
   * de l'acteur (revue étape 1, constat 2).
   */
  async function guardMemberManagement(
    ctx: Parameters<Parameters<typeof createAuthMiddleware>[0]>[0],
  ) {
    const path = ctx.path;
    if (path !== '/organization/update-member-role' && path !== '/organization/remove-member')
      return;
    const session = await getSessionFromCtx(ctx);
    if (!session) throw new APIError('UNAUTHORIZED');
    const body = (ctx.body ?? {}) as {
      organizationId?: unknown;
      memberId?: unknown;
      memberIdOrEmail?: unknown;
      role?: unknown;
    };
    const orgId =
      typeof body.organizationId === 'string'
        ? body.organizationId
        : session.session.activeOrganizationId;
    const ref = path === '/organization/update-member-role' ? body.memberId : body.memberIdOrEmail;
    if (typeof orgId !== 'string' || typeof ref !== 'string') deny('forbidden');
    const target = await targetMember(orgId, ref);
    if (!target) return; // Better Auth répondra « membre introuvable »
    if (path === '/organization/remove-member') {
      if (target.userId === session.user.id) return; // quitter l'organisation soi-même
      const role = await authorize(orgId, session.user.id, 'member:remove');
      if (!canManageMember(role, target.role)) deny('forbidden');
      return;
    }
    const role = await authorize(orgId, session.user.id, 'member:change_role');
    const roles = (Array.isArray(body.role) ? body.role : [body.role]) as unknown[];
    if (
      !canManageMember(role, target.role) ||
      !roles.every((r) => (assignableRoles(role) as unknown[]).includes(r))
    ) {
      deny('forbidden');
    }
  }

  return betterAuth({
    appName: 'Scoutra',
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins,
    telemetry: { enabled: false },
    database: drizzleAdapter(authDb, {
      provider: 'pg',
      schema: {
        user: schema.users,
        session: schema.sessions,
        account: schema.accounts,
        verification: schema.verifications,
        organization: schema.organizations,
        member: schema.members,
        invitation: schema.invitations,
        twoFactor: schema.twoFactors,
        rateLimit: schema.rateLimits,
      },
    }),
    advanced: {
      database: { generateId: 'uuid' },
      // Contrôle d'origine (CSRF) TOUJOURS actif : Better Auth le coupe sinon quand NODE_ENV=test.
      disableOriginCheck: false,
      disableCSRFCheck: false,
      cookiePrefix: 'scoutra',
      // IP client : seul l'en-tête posé par le reverse proxy de confiance est pris en compte.
      ipAddress: {
        ipAddressHeaders: [env.SCOUTRA_CLIENT_IP_HEADER],
        ...(env.SCOUTRA_TRUSTED_PROXIES.length
          ? { trustedProxies: env.SCOUTRA_TRUSTED_PROXIES }
          : {}),
      },
      useSecureCookies: production,
      defaultCookieAttributes: { httpOnly: true, sameSite: 'lax', secure: production },
    },
    session: {
      expiresIn: 7 * 24 * HOUR,
      updateAge: 24 * HOUR,
      freshAge: 15 * 60,
      additionalFields: {
        mfaVerifiedAt: { type: 'date', required: false, input: false },
      },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      requireEmailVerification: env.SCOUTRA_REQUIRE_EMAIL_VERIFICATION,
      revokeSessionsOnPasswordReset: true,
      password: { hash: hashPassword, verify: verifyPassword },
      sendResetPassword: async ({ user, url }) =>
        email.send({ to: user.email, kind: 'reset_password', url }),
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) =>
        email.send({ to: user.email, kind: 'verify_email', url }),
    },
    user: {
      additionalFields: {
        // Opérateur plateforme (console super-admin SaaS, prévue) : jamais modifiable par l'API.
        platformRole: { type: 'string', required: false, input: false, returned: true },
      },
    },
    socialProviders:
      env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
        ? {
            google: {
              clientId: env.GOOGLE_CLIENT_ID,
              clientSecret: env.GOOGLE_CLIENT_SECRET,
              ...googleOverrides,
            },
          }
        : {},
    account: {
      // Jetons OAuth (Google) chiffrés au repos (audit B13).
      encryptOAuthTokens: true,
      // Liaison Google ↔ compte existant UNIQUEMENT si Google certifie l'email (email_verified)
      // et si l'email local est vérifié. Aucun fournisseur « de confiance » qui contournerait ce
      // contrôle (revue étape 1, constat 1).
      // Jamais de liaison implicite : lier Google se fait depuis une session déjà ouverte.
      accountLinking: {
        enabled: true,
        requireLocalEmailVerified: true,
        disableImplicitLinking: true,
      },
    },
    rateLimit: {
      enabled: true,
      storage: 'database',
      window: 60,
      max: 100,
      customRules: {
        '/sign-in/email': { window: 60, max: 5 },
        '/sign-up/email': { window: HOUR, max: 5 },
        '/request-password-reset': { window: HOUR, max: 5 },
        '/send-verification-email': { window: HOUR, max: 5 },
        '/two-factor/verify-totp': { window: 60, max: 5 },
        '/two-factor/verify-backup-code': { window: 60, max: 5 },
        '/organization/invite-member': { window: HOUR, max: 30 },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        await guardOrganization(ctx);
        await guardMemberManagement(ctx);
        const field = PASSWORD_FIELDS[ctx.path];
        if (field) {
          const body = (ctx.body ?? {}) as { email?: unknown; [k: string]: unknown };
          const value = body[field];
          const address =
            typeof body.email === 'string'
              ? body.email
              : (await getSessionFromCtx(ctx))?.user.email;
          if (
            typeof value === 'string' &&
            value.length >= 12 &&
            (await compromised(value, address))
          )
            throw new APIError('BAD_REQUEST', {
              message: 'password_compromised',
              code: 'PASSWORD_COMPROMISED',
            });
        }
        if (ctx.path !== '/sign-in/email') return;
        const email = (ctx.body as { email?: unknown } | undefined)?.email;
        if (typeof email === 'string' && (await hitEmailLimit(email))) {
          await securityLog.record({
            event: 'sign_in.rate_limited',
            subjectHash: securityLog.subject(email),
            ...client(ctx.headers),
          });
          throw new APIError('TOO_MANY_REQUESTS', { message: 'rate_limited' });
        }
      }),
      after: createAuthMiddleware(async (ctx) => {
        const failed = ctx.context.returned instanceof APIError;
        const address = (ctx.body as { email?: unknown } | undefined)?.email;
        if (failed) {
          if (ctx.path === '/sign-in/email' || ctx.path.startsWith('/two-factor/verify'))
            await securityLog.record({
              event: ctx.path === '/sign-in/email' ? 'sign_in.failed' : 'two_factor.failed',
              subjectHash: typeof address === 'string' ? securityLog.subject(address) : null,
              ...client(ctx.headers),
            });
          return;
        }
        const event = ACCOUNT_EVENTS[ctx.path];
        if (event)
          await securityLog.record({
            event,
            userId: ctx.context.newSession?.user.id ?? ctx.context.session?.user.id,
            subjectHash: typeof address === 'string' ? securityLog.subject(address) : null,
            ...client(ctx.headers),
          });
      }),
    },
    databaseHooks: {
      session: {
        create: {
          after: async (session, context) => {
            await securityLog.record({
              event: 'session.created',
              userId: session.userId,
              ...client(context?.headers),
            });
          },
          before: async (session, context) => {
            const path = context?.path ?? '';
            // Reconnexion : la plus ancienne adhésion redevient l'organisation active (le rôle
            // reste relu en base à chaque requête).
            const [membership] = await authDb
              .select({ organizationId: schema.members.organizationId })
              .from(schema.members)
              .where(eq(schema.members.userId, session.userId))
              .orderBy(schema.members.createdAt)
              .limit(1);
            const activeOrganizationId =
              (session as { activeOrganizationId?: string | null }).activeOrganizationId ??
              membership?.organizationId ??
              null;
            if (TOTP_PATHS.has(path))
              return { data: { mfaVerifiedAt: new Date(), activeOrganizationId } };
            const [u] = await authDb
              .select({ twoFactor: schema.users.twoFactorEnabled })
              .from(schema.users)
              .where(eq(schema.users.id, session.userId))
              .limit(1);
            if (!u?.twoFactor) return { data: { mfaVerifiedAt: null, activeOrganizationId } };
            if (!PASSWORD_PATHS.has(path)) deny('two_factor_required');
            // Changement de mot de passe : la nouvelle session garde la vérification de l'actuelle.
            const current = context?.context.session?.session as
              { mfaVerifiedAt?: Date | null } | undefined;
            return {
              data: {
                activeOrganizationId,
                mfaVerifiedAt:
                  path === '/change-password' ? (current?.mfaVerifiedAt ?? null) : null,
              },
            };
          },
        },
      },
      user: {
        create: {
          // Inscription fermée par défaut : seul le PREMIER compte (installation) ou une
          // personne invitée (invitation en attente, non expirée) peut créer un compte.
          before: async (user) => {
            // Anti-abus de l'inscription publique : adresses jetables refusées.
            if (env.SCOUTRA_MODE === 'saas' && isDisposableEmail(user.email))
              throw new APIError('BAD_REQUEST', { message: 'disposable_email' });
            if (env.SCOUTRA_ALLOW_SIGNUP) return;
            const [{ n } = { n: 0 }] = await authDb.select({ n: count() }).from(schema.users);
            if (n === 0) return;
            const [invite] = await authDb
              .select({ id: schema.invitations.id })
              .from(schema.invitations)
              .where(
                and(
                  eq(sql`lower(${schema.invitations.email})`, user.email.toLowerCase()),
                  eq(schema.invitations.status, 'pending'),
                  gt(schema.invitations.expiresAt, new Date()),
                ),
              )
              .limit(1);
            if (!invite) throw new APIError('FORBIDDEN', { message: 'signup_disabled' });
          },
        },
      },
    },
    plugins: [
      organization({
        allowUserToCreateOrganization: true,
        organizationLimit: env.SCOUTRA_MODE === 'license' ? 1 : 5,
        creatorRole: 'owner',
        roles: BETTER_AUTH_ROLES,
        membershipLimit: 500,
        invitationExpiresIn: 48 * HOUR,
        invitationLimit: 100,
        cancelPendingInvitationsOnReInvite: true,
        requireEmailVerificationOnInvitation: true,
        teams: { enabled: false },
        schema: {
          organization: {
            additionalFields: {
              countryCode: { type: 'string', required: true, input: true },
              trialEligible: { type: 'boolean', required: false, input: false },
            },
          },
        },
        organizationHooks: {
          afterCreateInvitation: async ({ invitation, inviter }) => {
            await securityLog.organization({
              orgId: invitation.organizationId,
              actorId: inviter.id,
              action: 'member.invited',
              targetType: 'invitation',
              targetId: invitation.id,
              metadata: { role: String(invitation.role ?? 'member') },
            });
          },
          afterAcceptInvitation: async ({ invitation, user }) => {
            await securityLog.organization({
              orgId: invitation.organizationId,
              actorId: user.id,
              action: 'member.joined',
              targetType: 'user',
              targetId: user.id,
              metadata: { role: String(invitation.role ?? 'member') },
            });
          },
          afterUpdateMemberRole: async ({ member, previousRole, user }) => {
            await securityLog.organization({
              orgId: member.organizationId,
              actorId: null,
              action: 'member.role_changed',
              targetType: 'user',
              targetId: user.id,
              metadata: { from: previousRole, to: member.role },
            });
          },
          afterRemoveMember: async ({ member, user }) => {
            await securityLog.organization({
              orgId: member.organizationId,
              actorId: null,
              action: 'member.removed',
              targetType: 'user',
              targetId: user.id,
              metadata: { role: member.role },
            });
          },
          beforeUpdateOrganization: async ({ organization: org, user, member }) => {
            await authorize(member.organizationId, user.id, 'org:update');
            // Le pays d'établissement pilote la licence et les règles juridiques : il n'est pas
            // modifiable par l'interface (procédure support journalisée à prévoir).
            if ('countryCode' in org && org.countryCode !== undefined)
              deny('country_change_forbidden');
            return { data: org };
          },
          beforeDeleteOrganization: async ({ organization: org, user }) => {
            await authorize(org.id, user.id, 'org:delete');
          },
          beforeCreateInvitation: async ({ invitation, inviter, organization: org }) => {
            // Offre gratuite (après les 30 jours d'essai, sans abonnement) : un seul utilisateur.
            if (env.SCOUTRA_MODE === 'saas' && (await isSoloPlan(org.id))) deny('forbidden');
            const role = await authorize(invitation.organizationId, inviter.id, 'member:invite');
            if (!(assignableRoles(role) as string[]).includes(invitation.role)) deny('forbidden');
          },
          beforeCreateOrganization: async ({ organization: org, user }) => {
            const parsed = isoCountrySchema.safeParse(
              (org as { countryCode?: unknown }).countryCode,
            );
            if (!parsed.success)
              throw new APIError('BAD_REQUEST', { message: 'invalid_country_code' });
            // Essai gratuit : seulement pour la première organisation possédée par l'utilisateur
            // (revue étape 2, constat 4). Toujours fixé ici, jamais pris de la requête.
            const [{ n } = { n: 0 }] = await authDb
              .select({ n: count() })
              .from(schema.members)
              .where(and(eq(schema.members.userId, user.id), eq(schema.members.role, 'owner')));
            // Marque durable : supprimer son organisation ne redonne pas l'essai (audit B15).
            const marked = await authDb
              .update(schema.users)
              .set({ trialUsedAt: new Date() })
              .where(and(eq(schema.users.id, user.id), isNull(schema.users.trialUsedAt)))
              .returning({ id: schema.users.id });
            return {
              data: {
                ...org,
                countryCode: parsed.data,
                // Un seul essai par adresse normalisée et 3 par domaine d'entreprise (B13).
                trialEligible:
                  n === 0 && marked.length === 1 && (await claimTrial(authDb, user.email)),
              },
            };
          },
        },
        // L'identifiant d'invitation sert de jeton à usage unique (statut pending → accepted),
        // lié à l'email invité : Better Auth refuse l'acceptation par un autre compte.
        sendInvitationEmail: async (data) =>
          email.send({
            to: data.email,
            kind: 'invitation',
            url: `${env.BETTER_AUTH_URL}/invitations/${data.id}`,
          }),
      }),
      // Pas d'« appareil de confiance » : chaque session d'un compte 2FA passe par le code.
      twoFactor({ issuer: 'Scoutra', trustDeviceMaxAge: 0 }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
