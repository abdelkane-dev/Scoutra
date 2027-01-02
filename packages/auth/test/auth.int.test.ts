import { createHmac, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { loadEnv, webEnvSchema } from '@scoutra/config';
import { and, createDb, eq, schema, type DbHandle } from '@scoutra/db';
import { SIGN_IN_PER_EMAIL, createAuth, type Auth, type EmailMessage } from '../src';

const info = inject('db');
const BASE = 'http://localhost:3000';
const password = 'Mot-de-passe-solide-2026';

describe.skipIf(!info.available)('Better Auth (Postgres réel)', () => {
  let authDb: DbHandle;
  let migrator: DbHandle;
  let auth: Auth;
  const outbox: EmailMessage[] = [];
  const H: Record<string, Headers> = {};
  let orgId: string;

  const signUp = (email: string) =>
    auth.api.signUpEmail({ body: { email, password, name: email.split('@')[0]! } });
  async function signIn(email: string): Promise<Headers> {
    const res = await auth.api.signInEmail({ body: { email, password }, asResponse: true });
    expect(res.status).toBe(200);
    return new Headers({
      cookie: res.headers
        .getSetCookie()
        .map((c) => c.split(';')[0])
        .join('; '),
    });
  }
  const cookiesOf = (res: Response) =>
    res.headers
      .getSetCookie()
      .map((c) => c.split(';')[0]!)
      .filter((c) => !c.endsWith('='))
      .join('; ');
  const secrets: Record<string, string> = {};
  /** Code TOTP (RFC 6238) à partir du secret de l'URI otpauth. */
  function totp(secret: string): string {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    let bits = '';
    for (const c of secret) bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
    const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
    const h = createHmac('sha1', key).update(counter).digest();
    const n = (h.readUInt32BE(h.at(-1)! & 15) & 0x7fffffff) % 1_000_000;
    return String(n).padStart(6, '0');
  }
  /** Activation réelle de la 2FA : renvoie la session ouverte après le code. */
  async function enroll2fa(email: string, headers: Headers): Promise<Headers> {
    const { totpURI } = (await auth.api.enableTwoFactor({ headers, body: { password } })) as {
      totpURI: string;
    };
    secrets[email] = new URL(totpURI).searchParams.get('secret')!;
    const res = await auth.api.verifyTOTP({
      headers,
      body: { code: totp(secrets[email]) },
      asResponse: true,
    });
    expect(res.status).toBe(200);
    return new Headers({ cookie: cookiesOf(res) });
  }
  const sessionsOf = async (email: string) =>
    (
      await authDb.db
        .select({ s: schema.sessions })
        .from(schema.sessions)
        .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
        .where(eq(schema.users.email, email))
    ).map((r) => r.s);
  /** Connexion d'un compte 2FA : mot de passe puis code. */
  async function signIn2fa(email: string, trustDevice = false): Promise<Headers> {
    const first = await auth.api.signInEmail({ body: { email, password }, asResponse: true });
    expect(await first.clone().json()).toMatchObject({ twoFactorRedirect: true });
    const res = await auth.api.verifyTOTP({
      headers: new Headers({ cookie: cookiesOf(first) }),
      body: { code: totp(secrets[email]!), trustDevice },
      asResponse: true,
    });
    expect(res.status).toBe(200);
    return new Headers({ cookie: cookiesOf(res) });
  }
  const setTwoFactor = (email: string, on: boolean) =>
    authDb.db
      .update(schema.users)
      .set({ twoFactorEnabled: on })
      .where(eq(schema.users.email, email));
  const verifyAll = () => authDb.db.update(schema.users).set({ emailVerified: true });
  async function inviteAndJoin(
    by: Headers,
    email: string,
    role: 'admin' | 'manager' | 'member' | 'viewer' | 'billing',
  ) {
    const inv = await auth.api.createInvitation({
      headers: by,
      body: { email, role, organizationId: orgId },
    });
    await signUp(email);
    await verifyAll();
    H[email] = await signIn(email);
    await auth.api.acceptInvitation({ headers: H[email], body: { invitationId: inv.id } });
    return inv;
  }
  const memberOf = async (email: string) => {
    const [row] = await authDb.db
      .select({ id: schema.members.id, role: schema.members.role })
      .from(schema.members)
      .innerJoin(schema.users, eq(schema.users.id, schema.members.userId))
      .where(and(eq(schema.members.organizationId, orgId), eq(schema.users.email, email)));
    return row!;
  };

  beforeAll(async () => {
    authDb = createDb(info.authUrl, { max: 3 });
    migrator = createDb(info.migratorUrl, { max: 1 });
    const env = loadEnv(webEnvSchema, {
      NODE_ENV: 'test',
      DATABASE_URL: info.appUrl.replace(/:[^:@/]+@/, `:${randomBytes(16).toString('hex')}@`),
      DATABASE_AUTH_URL: info.authUrl,
      SCOUTRA_MASTER_KEY: randomBytes(32).toString('base64'),
      SCOUTRA_HASH_KEY: randomBytes(32).toString('base64'),
      BETTER_AUTH_SECRET: randomBytes(32).toString('base64url'),
      BETTER_AUTH_URL: BASE,
      SCOUTRA_REQUIRE_EMAIL_VERIFICATION: 'false',
      SCOUTRA_PWNED_PASSWORDS_CHECK: 'false',
      GOOGLE_CLIENT_ID: 'client-de-test-local',
      GOOGLE_CLIENT_SECRET: randomBytes(24).toString('hex'),
    });
    auth = createAuth({
      env,
      authDb: authDb.db,
      email: { send: async (m) => void outbox.push(m) },
      // Signature du jeton Google simulée ; son contenu (JWT non signé) est lu normalement.
      googleOverrides: { verifyIdToken: async () => true },
    });
    await authDb.db.delete(schema.users); // amorçage testé sur une table vide
    await authDb.db.delete(schema.rateLimits);
  });
  afterAll(() => Promise.all([authDb.close(), migrator.close()]));

  it('constat 1 : aucun fournisseur « de confiance » ne contourne email_verified', () => {
    const linking = auth.options.account?.accountLinking as
      { trustedProviders?: unknown[]; requireLocalEmailVerified?: boolean } | undefined;
    expect(linking?.trustedProviders ?? []).toEqual([]);
    expect(linking?.requireLocalEmailVerified).not.toBe(false);
  });

  it('le premier compte (installation) peut s’inscrire ; mot de passe en argon2id', async () => {
    const r = await signUp('owner@test.invalid');
    const [acc] = await authDb.db
      .select()
      .from(schema.accounts)
      .where(eq(schema.accounts.userId, r.user.id));
    expect(acc?.password?.startsWith('$argon2id$')).toBe(true);
  });

  it('inscription publique fermée ensuite', async () => {
    await expect(signUp('intrus@test.invalid')).rejects.toThrow(/signup_disabled/);
  });

  it('création d’organisation : pays obligatoire et validé, créateur owner', async () => {
    H.owner = await signIn('owner@test.invalid');
    await expect(
      auth.api.createOrganization({
        headers: H.owner,
        body: { name: 'X', slug: 'x', countryCode: 'ZZ' },
      }),
    ).rejects.toThrow(/invalid_country_code/);
    const org = await auth.api.createOrganization({
      headers: H.owner,
      body: { name: 'Démo Bamako', slug: 'demo-bamako', countryCode: 'ml' },
    });
    orgId = org!.id;
    const [row] = await authDb.db
      .select()
      .from(schema.organizations)
      .where(eq(schema.organizations.id, orgId));
    expect(row?.countryCode).toBe('ML');
    expect(row?.trialEligible).toBe(true);
    // L'essai est réservé pour l'adresse normalisée (B13).
    expect(await authDb.db.select().from(schema.trialClaims)).not.toHaveLength(0);
  });

  it('reconnexion : l’organisation de l’utilisateur redevient active', async () => {
    const [u] = await authDb.db
      .select({ email: schema.users.email })
      .from(schema.users)
      .innerJoin(schema.members, eq(schema.members.userId, schema.users.id))
      .where(eq(schema.members.organizationId, orgId));
    const session = await auth.api.getSession({ headers: await signIn(u!.email) });
    expect((session!.session as { activeOrganizationId?: string }).activeOrganizationId).toBe(
      orgId,
    );
  });

  it('constat 4 (étape 2) : essai réservé à la première organisation, non falsifiable', async () => {
    const org2 = await auth.api.createOrganization({
      headers: H.owner,
      body: { name: 'Seconde', slug: 'seconde', countryCode: 'SN', trialEligible: true } as never,
    });
    const [row] = await authDb.db
      .select()
      .from(schema.organizations)
      .where(eq(schema.organizations.id, org2!.id));
    expect(row?.trialEligible).toBe(false);
    await auth.api.setActiveOrganization({ headers: H.owner, body: { organizationId: orgId } });
  });

  it('constat 4 : action sensible refusée à un owner sans 2FA (code two_factor_required)', async () => {
    await expect(
      auth.api.createInvitation({
        headers: H.owner,
        body: { email: 'a@test.invalid', role: 'admin', organizationId: orgId },
      }),
    ).rejects.toThrow(/two_factor_required/);
    H.owner = await enroll2fa('owner@test.invalid', H.owner!);
  });

  it('invitation : à usage unique, liée à l’email invité', async () => {
    const inv = await auth.api.createInvitation({
      headers: H.owner,
      body: { email: 'member@test.invalid', role: 'member', organizationId: orgId },
    });
    expect(outbox.at(-1)).toMatchObject({ kind: 'invitation', to: 'member@test.invalid' });
    expect(outbox.at(-1)!.url).toContain(inv.id);
    await signUp('member@test.invalid');
    await verifyAll();
    H.member = await signIn('member@test.invalid');
    await expect(
      auth.api.acceptInvitation({ headers: H.owner, body: { invitationId: inv.id } }),
    ).rejects.toThrow();
    await auth.api.acceptInvitation({ headers: H.member, body: { invitationId: inv.id } });
    await expect(
      auth.api.acceptInvitation({ headers: H.member, body: { invitationId: inv.id } }),
    ).rejects.toThrow();
    expect((await memberOf('member@test.invalid')).role).toBe('member');
  });

  describe('constat 2 : routes /organization/* alignées sur la matrice', () => {
    beforeAll(async () => {
      await inviteAndJoin(H.owner!, 'admin@test.invalid', 'admin');
      H['admin@test.invalid'] = await enroll2fa('admin@test.invalid', H['admin@test.invalid']!);
    });

    it('un admin ne peut pas inviter un autre admin', async () => {
      await expect(
        auth.api.createInvitation({
          headers: H['admin@test.invalid'],
          body: { email: 'admin2@test.invalid', role: 'admin', organizationId: orgId },
        }),
      ).rejects.toThrow(/forbidden/i);
    });

    it('un admin peut inviter un membre', async () => {
      const inv = await auth.api.createInvitation({
        headers: H['admin@test.invalid'],
        body: { email: 'm2@test.invalid', role: 'member', organizationId: orgId },
      });
      expect(inv.role).toBe('member');
    });

    it('un admin ne peut pas promouvoir un membre (changement de rôle réservé au propriétaire)', async () => {
      const m = await memberOf('member@test.invalid');
      await expect(
        auth.api.updateMemberRole({
          headers: H['admin@test.invalid'],
          body: { memberId: m.id, role: 'admin', organizationId: orgId },
        }),
      ).rejects.toThrow(/forbidden/i);
      expect((await memberOf('member@test.invalid')).role).toBe('member');
    });

    it('un admin ne peut pas retirer le propriétaire ; un membre ne peut rien gérer', async () => {
      const owner = await memberOf('owner@test.invalid');
      await expect(
        auth.api.removeMember({
          headers: H['admin@test.invalid'],
          body: { memberIdOrEmail: owner.id, organizationId: orgId },
        }),
      ).rejects.toThrow();
      await expect(
        auth.api.createInvitation({
          headers: H.member!,
          body: { email: 'z@test.invalid', role: 'member', organizationId: orgId },
        }),
      ).rejects.toThrow();
      expect((await memberOf('owner@test.invalid')).role).toBe('owner');
    });

    it('un admin sans 2FA est bloqué sur les actions sensibles', async () => {
      await setTwoFactor('admin@test.invalid', false);
      await expect(
        auth.api.createInvitation({
          headers: H['admin@test.invalid'],
          body: { email: 'm3@test.invalid', role: 'member', organizationId: orgId },
        }),
      ).rejects.toThrow(/two_factor_required/);
      await setTwoFactor('admin@test.invalid', true);
      H['admin@test.invalid'] = await signIn2fa('admin@test.invalid');
    });

    it('le propriétaire (avec 2FA) peut changer un rôle', async () => {
      const m = await memberOf('member@test.invalid');
      await auth.api.updateMemberRole({
        headers: H.owner!,
        body: { memberId: m.id, role: 'admin', organizationId: orgId },
      });
      expect((await memberOf('member@test.invalid')).role).toBe('admin');
    });
  });

  describe('rôles étendus (manager, viewer, billing)', () => {
    it('un admin invite un manager, un viewer et un billing (rôles connus de Better Auth)', async () => {
      await inviteAndJoin(H['admin@test.invalid']!, 'manager@test.invalid', 'manager');
      await inviteAndJoin(H['admin@test.invalid']!, 'viewer@test.invalid', 'viewer');
      await inviteAndJoin(H['admin@test.invalid']!, 'billing@test.invalid', 'billing');
      expect((await memberOf('manager@test.invalid')).role).toBe('manager');
      expect((await memberOf('viewer@test.invalid')).role).toBe('viewer');
      expect((await memberOf('billing@test.invalid')).role).toBe('billing');
    });

    it('un manager ne peut ni inviter ni retirer ; un viewer non plus', async () => {
      H['manager@test.invalid'] = await enroll2fa(
        'manager@test.invalid',
        H['manager@test.invalid']!,
      );
      await expect(
        auth.api.createInvitation({
          headers: H['manager@test.invalid'],
          body: { email: 'x1@test.invalid', role: 'member', organizationId: orgId },
        }),
      ).rejects.toThrow();
      const viewer = await memberOf('viewer@test.invalid');
      await expect(
        auth.api.removeMember({
          headers: H['manager@test.invalid'],
          body: { memberIdOrEmail: viewer.id, organizationId: orgId },
        }),
      ).rejects.toThrow();
      await expect(
        auth.api.createInvitation({
          headers: H['viewer@test.invalid'],
          body: { email: 'x2@test.invalid', role: 'viewer', organizationId: orgId },
        }),
      ).rejects.toThrow();
      expect((await memberOf('viewer@test.invalid')).role).toBe('viewer');
    });

    it('un rôle inconnu est refusé à l’invitation', async () => {
      await expect(
        auth.api.createInvitation({
          headers: H.owner,
          body: { email: 'x3@test.invalid', role: 'superadmin' as never, organizationId: orgId },
        }),
      ).rejects.toThrow();
    });

    it('opérateur plateforme : ni l’API ni le rôle d’authentification ne peuvent le poser', async () => {
      await expect(
        auth.api.updateUser({
          headers: H['viewer@test.invalid'],
          body: { platformRole: 'operator' } as never,
        }),
      ).rejects.toThrow();
      await expect(
        authDb.db.update(schema.users).set({ platformRole: 'operator' }),
      ).rejects.toThrow();
    });
  });

  it('constat 3 : le pays d’établissement n’est pas modifiable, le nom l’est (owner)', async () => {
    await expect(
      auth.api.updateOrganization({
        headers: H.owner,
        body: { organizationId: orgId, data: { countryCode: 'FR' } },
      }),
    ).rejects.toThrow(/country_change_forbidden/);
    await expect(
      auth.api.updateOrganization({
        headers: H.owner,
        body: { organizationId: orgId, data: { countryCode: 'ZZ' } },
      }),
    ).rejects.toThrow();
    await auth.api.updateOrganization({
      headers: H.owner,
      body: { organizationId: orgId, data: { name: 'Démo SARL' } },
    });
    const [row] = await authDb.db
      .select()
      .from(schema.organizations)
      .where(eq(schema.organizations.id, orgId));
    expect(row).toMatchObject({ name: 'Démo SARL', countryCode: 'ML' });
  });

  describe('revue opérateur C1/H1 : aucune session sans second facteur', () => {
    const email = 'owner@test.invalid';
    const userId = async (who: string) =>
      (await authDb.db.select().from(schema.users).where(eq(schema.users.email, who)))[0]!.id;
    const linkGoogle = async (who: string) =>
      authDb.db.insert(schema.accounts).values({
        userId: await userId(who),
        providerId: 'google',
        accountId: `g-${who}`,
      });
    const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const google = (who: string) =>
      auth.api.signInSocial({
        body: {
          provider: 'google',
          idToken: {
            token: `${part({ alg: 'RS256' })}.${part({ sub: `g-${who}`, email: who, email_verified: true, name: 'G' })}.x`,
          },
        },
      });

    it('connexion Google (idToken) refusée pour un compte 2FA, sans session créée', async () => {
      // Contrôle : un compte SANS 2FA lié à Google se connecte.
      await linkGoogle('member@test.invalid');
      await expect(google('member@test.invalid')).resolves.toMatchObject({ redirect: false });
      // Pas de liaison implicite d'un compte existant.
      await expect(google(email)).rejects.toThrow(/not linked/);
      await linkGoogle(email);
      const before = (await sessionsOf(email)).length;
      await expect(google(email)).rejects.toThrow();
      expect(await sessionsOf(email)).toHaveLength(before);
    });

    it('connexion automatique après vérification d’email refusée pour un compte 2FA', async () => {
      await authDb.db
        .update(schema.users)
        .set({ emailVerified: false })
        .where(eq(schema.users.email, email));
      await auth.api.sendVerificationEmail({ body: { email } });
      const token = new URL(outbox.at(-1)!.url).searchParams.get('token')!;
      const before = (await sessionsOf(email)).length;
      await expect(auth.api.verifyEmail({ query: { token } })).rejects.toThrow(
        /two_factor_required/,
      );
      expect(await sessionsOf(email)).toHaveLength(before);
      await verifyAll();
    });

    it('mot de passe seul : aucune session ; code : session vérifiée ; pas d’appareil de confiance', async () => {
      await authDb.db.delete(schema.sessions);
      await auth.api.signInEmail({ body: { email, password } });
      expect(await sessionsOf(email)).toHaveLength(0);
      H.owner = await signIn2fa(email, true);
      const [s1] = await sessionsOf(email);
      expect(s1?.mfaVerifiedAt).toBeInstanceOf(Date);
      // Même en demandant à faire confiance à l'appareil, le code reste exigé ensuite.
      await signIn2fa(email);
    });

    it('session sans second facteur vérifié : action sensible refusée', async () => {
      H.owner = await signIn2fa(email);
      await authDb.db.update(schema.sessions).set({ mfaVerifiedAt: null });
      await expect(
        auth.api.createInvitation({
          headers: H.owner,
          body: { email: 'y1@test.invalid', role: 'member', organizationId: orgId },
        }),
      ).rejects.toThrow(/two_factor_required/);
    });

    it('activer la 2FA révoque les sessions ouvertes auparavant', async () => {
      const who = 'viewer@test.invalid';
      await signIn(who);
      const headers = await signIn(who);
      const old = (await sessionsOf(who)).map((x) => x.id);
      expect(old.length).toBeGreaterThan(1);
      await enroll2fa(who, headers);
      const now = await sessionsOf(who);
      expect(now).toHaveLength(1);
      expect(old).not.toContain(now[0]!.id);
      expect(now[0]!.mfaVerifiedAt).toBeInstanceOf(Date);
    });

    it('organisation suspendue : invitation impossible à accepter', async () => {
      await signUp('invite-susp@test.invalid').catch(() => undefined);
      H.owner = await signIn2fa(email);
      const inv = await auth.api.createInvitation({
        headers: H.owner,
        body: { email: 'invite-susp@test.invalid', role: 'member', organizationId: orgId },
      });
      await signUp('invite-susp@test.invalid');
      await verifyAll();
      const headers = await signIn('invite-susp@test.invalid');
      await migrator.db
        .update(schema.organizations)
        .set({ suspendedAt: new Date() })
        .where(eq(schema.organizations.id, orgId));
      await expect(
        auth.api.acceptInvitation({ headers, body: { invitationId: inv.id } }),
      ).rejects.toThrow(/organization_suspended/);
      await migrator.db
        .update(schema.organizations)
        .set({ suspendedAt: null })
        .where(eq(schema.organizations.id, orgId));
    });
  });

  const attempt = (email: string, ip: string, origin = BASE) =>
    auth.handler(
      new Request(`${BASE}/api/auth/sign-in/email`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin, 'x-forwarded-for': ip },
        body: JSON.stringify({ email, password: 'mauvais-mot-de-passe' }),
      }),
    );

  it('limite de tentatives par IP', async () => {
    await authDb.db.delete(schema.rateLimits);
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++)
      statuses.push((await attempt('owner@test.invalid', '203.0.113.7')).status);
    expect(statuses.slice(0, 5).every((s) => s === 401)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
  });

  it('constat 5 : limite par email, même en changeant d’IP à chaque essai', async () => {
    const statuses: number[] = [];
    for (let i = 0; i <= SIGN_IN_PER_EMAIL.max; i++) {
      statuses.push((await attempt('cible@test.invalid', `198.51.100.${i + 1}`)).status);
    }
    expect(statuses.slice(0, SIGN_IN_PER_EMAIL.max).every((s) => s === 401)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
    // Un autre email n'est pas bloqué.
    expect((await attempt('autre@test.invalid', '198.51.100.200')).status).toBe(401);
  });

  it('mutation depuis une origine non autorisée refusée (CSRF)', async () => {
    const res = await auth.handler(
      new Request(`${BASE}/api/auth/sign-in/email`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'https://evil.example',
          cookie: 'scoutra.session_token=x',
        },
        body: JSON.stringify({ email: 'owner@test.invalid', password }),
      }),
    );
    expect(res.status).toBe(403);
  });
});
