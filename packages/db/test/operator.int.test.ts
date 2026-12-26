import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import {
  eq,
  grantOperatorCredits,
  operatorAudit,
  operatorHealth,
  operatorOrganization,
  operatorOrganizations,
  operatorRecord,
  operatorSetSuspension,
  schema,
  setPlatformOperator,
  sql,
  withTenant,
} from '../src';
import { expectPgError, handles, seedOrgAndOwner } from './helpers';

const info = inject('db');
const s = schema;

describe.skipIf(!info.available)('console opérateur', () => {
  let h: ReturnType<typeof handles>;
  let op: string;
  let T: { orgId: string; userId: string };
  let opEmail: string;

  beforeAll(async () => {
    h = handles(info);
    T = await seedOrgAndOwner(h.auth, 'operated');
    op = randomUUID();
    opEmail = `op-${op}@test.invalid`;
    await h.auth.db.insert(s.users).values({ id: op, name: 'Opératrice', email: opEmail });
  });
  afterAll(async () => {
    await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  it('refuse un utilisateur ordinaire, puis un opérateur sans 2FA ou à connexion sociale', async () => {
    const denied = { code: 'forbidden', status: 403 };
    await expect(
      operatorOrganizations(h.app.db, T.userId, { limit: 10, offset: 0 }),
    ).rejects.toMatchObject(denied);
    const r = await setPlatformOperator(h.migrator.db, opEmail.toUpperCase(), true);
    expect(r?.userId).toBe(op);
    await expect(
      operatorOrganizations(h.app.db, op, { limit: 10, offset: 0 }),
    ).rejects.toMatchObject(denied);
    await h.auth.db.update(s.users).set({ twoFactorEnabled: true }).where(eq(s.users.id, op));
    await h.auth.db
      .insert(s.accounts)
      .values({ id: randomUUID(), userId: op, providerId: 'google', accountId: 'x' });
    await expect(
      operatorOrganizations(h.app.db, op, { limit: 10, offset: 0 }),
    ).rejects.toMatchObject(denied);
    await h.auth.db.delete(s.accounts).where(eq(s.accounts.userId, op));
    const list = await operatorOrganizations(h.app.db, op, {
      q: 'Org operated',
      limit: 10,
      offset: 0,
    });
    expect(list.total).toBe(1);
    expect(list.items[0]).toMatchObject({ id: T.orgId, members: 1, status: 'active' });
  });

  it('le rôle applicatif ne voit rien d’autre que son organisation et ne suspend pas', async () => {
    const rows = await h.app.db.select().from(s.organizations);
    expect(rows).toHaveLength(0);
    await expectPgError(h.app.db.execute(sql`select * from operator_audit_log`), ['42501']);
    await expectPgError(h.app.db.execute(sql`select app_require_operator(${op}::uuid)`), ['42501']);
    await expectPgError(
      h.auth.db
        .update(s.organizations)
        .set({ suspendedAt: new Date() })
        .where(eq(s.organizations.id, T.orgId)),
      ['42501'],
    );
    await expectPgError(
      h.auth.db.update(s.users).set({ platformRole: 'operator' }).where(eq(s.users.id, T.userId)),
      ['42501'],
    );
  });

  it('octroie des crédits une seule fois par requestId, avec audit ; refus = rien', async () => {
    const g = {
      operatorId: op,
      orgId: T.orgId,
      credits: 50,
      reason: 'geste commercial',
      requestId: randomUUID(),
      expiresAt: new Date(Date.now() + 86_400_000),
    };
    expect(await grantOperatorCredits(h.app.db, g)).toEqual({ granted: true, balanceMc: 50_000 });
    expect(await grantOperatorCredits(h.app.db, g)).toEqual({ granted: false, balanceMc: 50_000 });
    await expect(
      grantOperatorCredits(h.app.db, { ...g, operatorId: T.userId, requestId: randomUUID() }),
    ).rejects.toMatchObject({ code: 'forbidden' });
    const detail = (await operatorOrganization(h.app.db, op, T.orgId)) as {
      credits: { remainingMc: number }[];
      ledger: unknown[];
      audit: { action: string }[];
      members: unknown[];
    };
    expect(detail.credits).toHaveLength(1);
    expect(detail.ledger).toHaveLength(1);
    expect(detail.members).toHaveLength(1);
    expect(detail.audit[0]?.action).toBe('operator.credits_granted');
    expect(await operatorOrganization(h.app.db, op, randomUUID())).toBeNull();
  });

  it('octroi : refus pour sa propre organisation et au-delà du plafond journalier', async () => {
    const grant = (orgId: string, credits: number) =>
      grantOperatorCredits(h.app.db, {
        operatorId: op,
        orgId,
        credits,
        reason: 'test plafond',
        requestId: randomUUID(),
        expiresAt: new Date(Date.now() + 86_400_000),
      });
    const mine = await seedOrgAndOwner(h.auth, 'own');
    await h.auth.db
      .insert(s.members)
      .values({ organizationId: mine.orgId, userId: op, role: 'admin' });
    await expect(grant(mine.orgId, 1)).rejects.toMatchObject({ code: 'conflict' });
    await grant(T.orgId, 100_000);
    await expect(grant(T.orgId, 100_000)).rejects.toMatchObject({ code: 'quota_exceeded' });
    const balance = await withTenant(h.app.db, T, (tx) => tx.select().from(s.creditBuckets));
    expect(balance).toHaveLength(2);
  });

  it('promotion : les sessions existantes sont révoquées', async () => {
    await h.auth.db
      .insert(s.sessions)
      .values({ userId: op, token: randomUUID(), expiresAt: new Date(Date.now() + 1e6) });
    await setPlatformOperator(h.migrator.db, opEmail, true);
    expect(await h.auth.db.select().from(s.sessions).where(eq(s.sessions.userId, op))).toEqual([]);
  });

  it('suspend (campagnes en pause, audit) puis réactive ; santé et journal lisibles', async () => {
    const [c] = await withTenant(h.app.db, T, (tx) =>
      tx
        .insert(s.campaigns)
        .values({
          organizationId: T.orgId,
          createdBy: T.userId,
          name: 'C',
          promptText: 'PME à Dakar',
          prospectingModel: 'b2b',
          status: 'running',
        })
        .returning(),
    );
    expect(await operatorSetSuspension(h.app.db, op, T.orgId, true, 'abus signalé')).toBe('ok');
    expect(await operatorSetSuspension(h.app.db, op, T.orgId, true, 'abus signalé')).toBe(
      'unchanged',
    );
    const seen = await withTenant(h.app.db, T, async (tx) => ({
      org: (await tx.select().from(s.organizations))[0]!,
      campaign: (await tx.select().from(s.campaigns).where(eq(s.campaigns.id, c!.id)))[0]!,
    }));
    expect(seen.org.suspendedAt).not.toBeNull();
    expect(seen.campaign.status).toBe('paused');
    expect(await operatorSetSuspension(h.app.db, op, T.orgId, false, 'régularisé')).toBe('ok');
    await expectPgError(operatorSetSuspension(h.app.db, op, T.orgId, true, ' '), ['23514']);

    const health = await operatorHealth(h.app.db, op);
    expect(health).toHaveProperty('queue');
    expect(health).toHaveProperty('aiCosts');
    await operatorRecord(h.app.db, op, 'health.viewed', null);
    const audit = await operatorAudit(h.app.db, op, { limit: 100 });
    expect(audit.map((a) => (a as unknown as { action: string }).action)).toEqual(
      expect.arrayContaining(['operator.granted', 'credits.granted', 'health.viewed']),
    );
  });
});
