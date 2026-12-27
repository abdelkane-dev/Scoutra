/** Consentement WhatsApp : enregistrement avec source, lecture, retrait, portée. */
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { Actor } from '@scoutra/crm';
import { keyedHash } from '@scoutra/crypto';
import { schema, withTenant } from '@scoutra/db';
import { consentStatus, recordOptIn, revokeOptIn } from '../src/hub';
import { handles, seedOrgAndOwner } from '../../db/test/helpers';

const info = inject('db');
const hashKey = randomBytes(32);

describe.skipIf(!info.available)('consentement WhatsApp', () => {
  let h: ReturnType<typeof handles>;
  let actor: Actor;
  const T = <R>(fn: Parameters<typeof withTenant<R>>[2]) => withTenant(h.app.db, actor, fn);

  beforeAll(async () => {
    h = handles(info);
    const O = await seedOrgAndOwner(h.auth, 'consent', 'FR');
    actor = { ...O, ownerOnly: null, canAssign: false };
  });
  afterAll(async () => {
    if (h) await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  it('enregistre, affiche puis retire ; hors portée : introuvable', async () => {
    const id = await T(async (tx) => {
      const [p] = await tx
        .insert(schema.prospects)
        .values({
          organizationId: actor.orgId,
          kind: 'company',
          prospectingModel: 'b2b',
          displayName: 'Consent',
          countryCode: 'FR',
          dedupeKey: `consent-${actor.orgId}`,
          deliveredAt: new Date(),
          ownerUserId: actor.userId,
        })
        .returning({ id: schema.prospects.id });
      await tx.insert(schema.contacts).values({
        organizationId: actor.orgId,
        prospectId: p!.id,
        channel: 'phone',
        valueHash: keyedHash('+33612345678', hashKey, 'contact:phone'),
        valueEncrypted: {},
      });
      return p!.id;
    });
    expect(await T((tx) => consentStatus(tx, actor, id))).toEqual({
      hasPhone: true,
      consent: null,
    });
    await T((tx) =>
      recordOptIn(tx, actor, {
        prospectId: id,
        source: 'form',
        proof: 'Formulaire du salon, case cochée',
        givenAt: new Date(Date.now() - 1000).toISOString(),
      }),
    );
    expect((await T((tx) => consentStatus(tx, actor, id))).consent).toMatchObject({
      source: 'form',
      revokedAt: null,
    });
    const stranger = { ...actor, ownerOnly: '00000000-0000-4000-8000-000000000000' };
    await expect(T((tx) => revokeOptIn(tx, stranger, id))).rejects.toMatchObject({
      code: 'not_found',
    });
    await T((tx) => revokeOptIn(tx, actor, id));
    expect((await T((tx) => consentStatus(tx, actor, id))).consent!.revokedAt).toBeInstanceOf(Date);
    // M2 : un consentement antidaté ne remplace ni le retrait ni la preuve précédente.
    const record = (givenAt: Date, proof: string) =>
      T((tx) =>
        recordOptIn(tx, actor, {
          prospectId: id,
          source: 'email',
          proof,
          givenAt: givenAt.toISOString(),
        }),
      );
    await expect(
      record(new Date(Date.now() - 3_600_000), 'Ancien message retrouvé'),
    ).rejects.toMatchObject({ code: 'invalid_input' });
    await record(new Date(), 'Nouvel accord écrit après le retrait');
    const history = await T((tx) =>
      tx.select().from(schema.messagingOptins).orderBy(schema.messagingOptins.recordedAt),
    );
    expect(history.map((r) => [r.proof, !!r.revokedAt])).toEqual([
      ['Formulaire du salon, case cochée', true],
      ['Nouvel accord écrit après le retrait', false],
    ]);
    for (const change of [{ proof: 'réécrite' }, { revokedAt: null }])
      await expect(T((tx) => tx.update(schema.messagingOptins).set(change))).rejects.toThrow();
    await expect(T((tx) => tx.delete(schema.messagingOptins))).rejects.toThrow();
  });
});
