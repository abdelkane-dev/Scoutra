import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createKeyring, encryptSecret, keyedHash } from '@scoutra/crypto';
import { schema, withTenant } from '@scoutra/db';
import {
  applyOptOut,
  buildMime,
  checkSend,
  finishConnect,
  headerValue,
  optOutToken,
  readOptOutToken,
  sendEmail,
  startConnect,
  type MailDeps,
  type MailHttp,
} from '../src';
import { handles, seedOrgAndOwner } from '../../db/test/helpers';

const info = inject('db');
const keyring = createKeyring(1, { 1: randomBytes(32).toString('base64') });
const hashKey = randomBytes(32);

describe('messages sortants : en-têtes et jeton', () => {
  it('aucune injection d’en-tête ; désinscription en un clic', () => {
    expect(headerValue('Bonjour\r\nBcc: x@y.z')).not.toContain('\n');
    const mime = buildMime({
      from: 'a@b.co',
      to: 'c@d.co',
      subject: 'Été',
      body: 'x',
      unsubscribeUrl: 'https://s/u',
    });
    expect(mime).toContain('List-Unsubscribe: <https://s/u>');
    expect(mime).toContain('List-Unsubscribe-Post: List-Unsubscribe=One-Click');
    expect(() =>
      buildMime({
        from: 'a@b.co',
        to: 'c@d.co\r\nBcc: e@f.co',
        subject: 's',
        body: 'b',
        unsubscribeUrl: 'u',
      }),
    ).toThrow();
  });
  it('jeton signé : toute altération est refusée', () => {
    const org = '7b6f6a0e-9d5a-4a7e-8a44-0d1b7f6f2a11';
    const token = optOutToken(hashKey, org, 'a'.repeat(64));
    expect(readOptOutToken(hashKey, token)).toEqual({ orgId: org, valueHash: 'a'.repeat(64) });
    expect(readOptOutToken(hashKey, `${token}x`)).toBeNull();
    expect(readOptOutToken(randomBytes(32), token)).toBeNull();
  });
});

describe.skipIf(!info.available)('envoi validé un par un (fournisseur simulé)', () => {
  let h: ReturnType<typeof handles>;
  let O: { orgId: string; userId: string };
  let company: string;
  let person: string;
  const calls: { url: string; body: string }[] = [];
  const http: MailHttp = async (url, req) => {
    calls.push({ url, body: req.body });
    if (url.includes('/token')) {
      const id = Buffer.from(JSON.stringify({ email: 'vendeur@exemple.sn' })).toString('base64url');
      return {
        status: 200,
        json: {
          access_token: 'jeton-acces-fictif',
          refresh_token: 'jeton-rafraichir-fictif',
          expires_in: 3600,
          scope: 'https://www.googleapis.com/auth/gmail.send',
          id_token: `x.${id}.y`,
        },
      };
    }
    return { status: 200, json: { id: 'msg-1' } };
  };
  const deps = (): MailDeps => ({
    db: h.app.db,
    keyring,
    hashKey,
    baseUrl: 'https://app.test.invalid',
    apps: { google: { clientId: 'client-fictif', clientSecret: 'secret-fictif' } },
    http,
  });

  beforeAll(async () => {
    h = handles(info);
    O = await seedOrgAndOwner(h.auth, 'mail', 'SN');
    [company, person] = await withTenant(h.app.db, O, async (tx) => {
      const ids: string[] = [];
      for (const [kind, mail] of [
        ['company', 'contact@cible.example.org'],
        ['person', 'personne@mail.example.org'],
      ] as const) {
        const [p] = await tx
          .insert(schema.prospects)
          .values({
            organizationId: O.orgId,
            kind,
            prospectingModel: 'b2b',
            displayName: `Cible ${kind}`,
            countryCode: 'SN',
            dedupeKey: `mail-${kind}`,
            deliveredAt: new Date(),
            channelDecisions: [{ channel: 'email', outcome: 'allow', conditions: {} }],
          })
          .returning({ id: schema.prospects.id });
        await tx.insert(schema.contacts).values({
          organizationId: O.orgId,
          prospectId: p!.id,
          channel: 'email',
          valueEncrypted: encryptSecret(
            mail,
            { orgId: O.orgId, purpose: 'contact:email' },
            keyring,
          ),
          valueHash: keyedHash(mail, hashKey, 'contact:email'),
        });
        ids.push(p!.id);
      }
      return ids as [string, string];
    });
  });
  afterAll(async () => {
    await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  it('connexion (état à usage unique), garde-fou, envoi unique, plafond, désinscription', async () => {
    const d = deps();
    const actor = { ...O, ownerOnly: null, canAssign: true };
    const { url } = await startConnect(d, O, 'google');
    const q = new URL(url).searchParams;
    expect(q.get('code_challenge_method')).toBe('S256');
    expect(q.get('scope')).not.toContain('gmail.readonly');
    await expect(
      finishConnect(d, O, 'google', { code: 'c', state: 'x'.repeat(43) }),
    ).rejects.toMatchObject({ code: 'invalid_input' });
    await finishConnect(d, O, 'google', { code: 'c', state: q.get('state')! });
    await expect(
      finishConnect(d, O, 'google', { code: 'c', state: q.get('state')! }),
    ).rejects.toMatchObject({ code: 'invalid_input' });
    const [box] = await withTenant(h.app.db, O, (tx) => tx.select().from(schema.mailboxes));
    expect(JSON.stringify(box)).not.toContain('jeton-');

    expect(await checkSend(d, actor, person)).toMatchObject({
      allowed: false,
      reason: 'individual_without_consent',
      to: null,
    });
    const input = {
      prospectId: company,
      mailboxId: box!.id,
      subject: 'Bonjour',
      body: 'Une question sur vos fournitures.',
      language: 'fr' as const,
    };
    await expect(sendEmail(d, actor, { ...input, prospectId: person })).rejects.toMatchObject({
      code: 'forbidden',
    });
    expect(await sendEmail(d, actor, input)).toMatchObject({
      sent: true,
      to: 'contact@cible.example.org',
    });
    const sent = calls.at(-1)!;
    const mime = Buffer.from(
      (JSON.parse(sent.body) as { raw: string }).raw,
      'base64url',
    ).toString();
    expect(mime).toContain('/api/email/optout?token=');
    await expect(sendEmail(d, actor, input)).rejects.toMatchObject({ code: 'conflict' });
    await withTenant(h.app.db, O, (tx) => tx.update(schema.mailboxes).set({ dailyLimit: 1 }));
    await expect(sendEmail(d, actor, { ...input, subject: 'Autre' })).rejects.toMatchObject({
      code: 'quota_exceeded',
    });
    const token = new URL(
      /https:\/\/app\.test\.invalid\/api\/email\/optout\?token=[\w.-]+/.exec(
        Buffer.from(mime.split('\r\n\r\n')[1]!, 'base64').toString(),
      )![0],
    ).searchParams.get('token')!;
    await applyOptOut(h.app.db, readOptOutToken(hashKey, token)!);
    expect(await checkSend(d, actor, company)).toMatchObject({ allowed: false });
  });
});
