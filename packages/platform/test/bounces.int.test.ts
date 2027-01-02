import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createKeyring, encryptSecret, keyedHash } from '@scoutra/crypto';
import { listBounces, reportBounce, type BounceContext } from '@scoutra/crm';
import { eq, grantCredits, schema, walletBalanceMc, withTenant } from '@scoutra/db';
import {
  bouncedEmails,
  handleInbound,
  hookToken,
  reverifyStale,
  sealAuth,
  type HubDeps,
} from '../src';
import { handles, seedOrgAndOwner } from '../../db/test/helpers';

const info = inject('db');
const DAY = 86_400_000;

describe('notifications de rebond des outils de campagne', () => {
  it('rebonds définitifs seulement, adresses valides seulement', () => {
    expect(bouncedEmails('lemlist', { type: 'emailsBounced', leadEmail: 'A@x.sn' })).toEqual([
      'a@x.sn',
    ]);
    expect(
      bouncedEmails('instantly', { event_type: 'email_bounced', lead_email: 'a@x.sn' }),
    ).toEqual(['a@x.sn']);
    expect(bouncedEmails('smartlead', { event_type: 'EMAIL_BOUNCE', to_email: 'a@x.sn' })).toEqual([
      'a@x.sn',
    ]);
    expect(
      bouncedEmails('brevo', [
        { event: 'hard_bounce', email: 'a@x.sn' },
        { event: 'soft_bounce', email: 'b@x.sn' },
        { event: 'delivered', email: 'c@x.sn' },
        { event: 'hardBounce', email: 'pas une adresse' },
      ]),
    ).toEqual(['a@x.sn']);
    expect(bouncedEmails('slack', { event: 'hard_bounce', email: 'a@x.sn' })).toEqual([]);
  });
});

describe.skipIf(!info.available)('rebond = crédit rendu', () => {
  let h: ReturnType<typeof handles>;
  let O: { orgId: string; userId: string };
  let other: { orgId: string; userId: string };
  const keyring = createKeyring(1, { 1: randomBytes(32).toString('base64') });
  const hashKey = randomBytes(32);

  const ctx = (o = O): BounceContext => ({
    ...o,
    hashKey,
    keyring,
    mode: 'saas',
    ownerOnly: null,
    source: 'manual',
  });
  const T = <R>(fn: Parameters<typeof withTenant<R>>[2]) => withTenant(h.app.db, O, fn);
  const balance = () => T((tx) => walletBalanceMc(tx, O.orgId));

  /** Prospect livré avec un email, débité de `mc`, `daysAgo` jours auparavant. */
  async function delivered(email: string, mc = 1000, daysAgo = 1) {
    const at = new Date(Date.now() - daysAgo * DAY);
    return T(async (tx) => {
      const [p] = await tx
        .insert(schema.prospects)
        .values({
          organizationId: O.orgId,
          kind: 'company',
          prospectingModel: 'b2b',
          displayName: email,
          countryCode: 'SN',
          dedupeKey: email,
          deliveredAt: at,
        })
        .returning();
      const [c] = await tx
        .insert(schema.contacts)
        .values({
          organizationId: O.orgId,
          prospectId: p!.id,
          channel: 'email',
          valueEncrypted: encryptSecret(
            email,
            { orgId: O.orgId, purpose: 'contact:email' },
            keyring,
          ),
          valueHash: keyedHash(email, hashKey, 'contact:email'),
          verificationStatus: 'valid',
        })
        .returning();
      await tx.insert(schema.creditConsumptions).values({
        organizationId: O.orgId,
        campaignId: randomUUID(),
        prospectId: p!.id,
        amountMc: mc,
        idempotencyKey: `deliver:${p!.id}`,
      });
      return { prospectId: p!.id, contactId: c!.id };
    });
  }

  beforeAll(async () => {
    h = handles(info);
    O = await seedOrgAndOwner(h.auth, 'bounce', 'SN');
    other = await seedOrgAndOwner(h.auth, 'bounce-b', 'SN');
    await T((tx) =>
      grantCredits(tx, {
        orgId: O.orgId,
        origin: 'pack',
        amountMc: 100_000,
        expiresAt: new Date(Date.now() + 90 * DAY),
        ref: 'test',
      }),
    );
  });
  afterAll(async () => {
    await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  it('rend le débit une seule fois, invalide la coordonnée et bloque la recollecte', async () => {
    const d = await delivered('a@exemple.sn');
    const before = await balance();
    const first = await T((tx) => reportBounce(tx, ctx(), { contactId: d.contactId }));
    expect(first).toEqual([{ prospectId: d.prospectId, status: 'refunded', credits: 1 }]);
    expect(await balance()).toBe(before + 1000);
    const again = await T((tx) =>
      reportBounce(tx, ctx(), { channel: 'email', value: 'A@exemple.sn' }),
    );
    expect(again).toEqual([{ prospectId: d.prospectId, status: 'duplicate', credits: 0 }]);
    expect(await balance()).toBe(before + 1000);
    const [contact] = await T((tx) =>
      tx.select().from(schema.contacts).where(eq(schema.contacts.id, d.contactId)),
    );
    expect(contact!.verificationStatus).toBe('invalid');
    const suppressed = await T((tx) => tx.select().from(schema.suppressionList));
    expect(suppressed.map((s) => s.reason)).toContain('bounce');
    const journal = await T((tx) => listBounces(tx, null));
    expect(JSON.stringify(journal)).not.toContain(
      keyedHash('a@exemple.sn', hashKey, 'contact:email'),
    );
    expect(journal[0]).toMatchObject({ status: 'refunded', credits: 1, source: 'manual' });
  });

  it('hors délai, valeur inconnue, autre organisation, autre membre : rien n’est rendu', async () => {
    const old = await delivered('vieux@exemple.sn', 1000, 45);
    const before = await balance();
    const [r] = await T((tx) => reportBounce(tx, ctx(), { contactId: old.contactId }));
    expect(r).toMatchObject({ status: 'outside_window', credits: 0 });
    expect(
      await T((tx) => reportBounce(tx, ctx(), { channel: 'email', value: 'x@exemple.sn' })),
    ).toEqual([]);
    const d = await delivered('b@exemple.sn');
    await expect(
      withTenant(h.app.db, other, (tx) => reportBounce(tx, ctx(other), { contactId: d.contactId })),
    ).rejects.toThrow();
    await expect(
      T((tx) => reportBounce(tx, { ...ctx(), ownerOnly: O.userId }, { contactId: d.contactId })),
    ).rejects.toThrow();
    expect(await balance()).toBe(before);
    expect(await withTenant(h.app.db, other, (tx) => listBounces(tx, null))).toEqual([]);
  });

  it('plafond glissant : au-delà, signalé mais non rendu', async () => {
    const big = await delivered('gros@exemple.sn', 30_000);
    const [r] = await T((tx) => reportBounce(tx, ctx(), { contactId: big.contactId }));
    expect(r!.status).toBe('partial');
    expect(r!.credits).toBeLessThan(30);
    const more = await delivered('encore@exemple.sn');
    const [next] = await T((tx) => reportBounce(tx, ctx(), { contactId: more.contactId }));
    expect(next).toMatchObject({ status: 'capped', credits: 0 });
  });

  it('webhook d’un outil de campagne : adresse signée exigée, rejeu sans effet', async () => {
    const deps: HubDeps = {
      db: h.app.db,
      keyring,
      hashKey,
      baseUrl: 'https://app.exemple.com',
      env: {},
      mode: 'license',
    };
    const d = await delivered('hook@exemple.sn');
    const [conn] = await T((tx) =>
      tx
        .insert(schema.connections)
        .values({
          organizationId: O.orgId,
          connector: 'lemlist',
          auth: sealAuth(deps, O.orgId, 'lemlist', { apiKey: 'cle-de-test' }),
        })
        .returning(),
    );
    const req = {
      method: 'POST' as const,
      headers: {},
      query: {},
      body: JSON.stringify({ type: 'emailsBounced', leadEmail: 'hook@exemple.sn' }),
    };
    expect((await handleInbound(deps, 'faux.jeton', req)).status).toBe(404);
    const token = hookToken(hashKey, O.orgId, conn!.id);
    expect((await handleInbound(deps, token, req)).status).toBe(200);
    expect((await handleInbound(deps, token, req)).status).toBe(200);
    const journal = await T((tx) => listBounces(tx, null));
    expect(journal.filter((b) => b.prospectId === d.prospectId)).toEqual([
      expect.objectContaining({ source: 'connector:lemlist', status: 'license' }),
    ]);
  });
});

describe.skipIf(!info.available)('fraîcheur : revérification avant export', () => {
  it('revérifie les coordonnées anciennes sans rétrograder sur une réponse inconnue', async () => {
    const h = handles(info);
    const O = await seedOrgAndOwner(h.auth, 'fresh', 'SN');
    const keyring = createKeyring(1, { 1: randomBytes(32).toString('base64') });
    const old = new Date(Date.now() - 200 * DAY);
    const T = <R>(fn: Parameters<typeof withTenant<R>>[2]) => withTenant(h.app.db, O, fn);
    const id = await T(async (tx) => {
      const [p] = await tx
        .insert(schema.prospects)
        .values({
          organizationId: O.orgId,
          kind: 'company',
          prospectingModel: 'b2b',
          displayName: 'Ancien',
          countryCode: 'SN',
          dedupeKey: 'ancien',
        })
        .returning();
      await tx.insert(schema.contacts).values({
        organizationId: O.orgId,
        prospectId: p!.id,
        channel: 'email',
        valueEncrypted: encryptSecret(
          'a@ancien.sn',
          { orgId: O.orgId, purpose: 'contact:email' },
          keyring,
        ),
        valueHash: 'h'.repeat(64),
        verificationStatus: 'valid',
        verifiedAt: old,
      });
      return p!.id;
    });
    const contact = () => T(async (tx) => (await tx.select().from(schema.contacts))[0]!);
    const run = (reacher?: 'invalid') =>
      reverifyStale(h.app.db, {
        orgId: O.orgId,
        keyring,
        prospectIds: [id],
        maxAgeDays: 90,
        verify: {
          resolveMx: async () => ['mx'],
          ...(reacher ? { reacher: async () => reacher } : {}),
        },
      });
    expect(await run()).toMatchObject({ checked: 1, changed: 0 });
    expect(await contact()).toMatchObject({ verificationStatus: 'valid', verifiedAt: old });
    expect(await run('invalid')).toMatchObject({ checked: 1, changed: 1 });
    expect((await contact()).verificationStatus).toBe('invalid');
    expect(await run('invalid')).toMatchObject({ checked: 0 });
    await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });
});
