import { randomBytes } from 'node:crypto';
import { afterAll, describe, expect, inject, it } from 'vitest';
import {
  decryptSecret,
  encryptSecret,
  keyringFromEnv,
  type EncryptedSecret,
} from '@scoutra/crypto';
import { schema, withTenant } from '@scoutra/db';
import { rewrapAll } from '../src';
import { handles, seedOrgAndOwner } from '../../db/test/helpers';

const info = inject('db');

describe.skipIf(!info.available)('rotation de la clé maître (audit M7)', () => {
  const h = info.available ? handles(info) : null;
  afterAll(async () => {
    if (h) await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  it('ancienne clé lue pendant la rotation, secrets ré-enveloppés, ancienne clé retirée', async () => {
    const [k1, k2] = [randomBytes(32).toString('base64'), randomBytes(32).toString('base64')];
    const old = keyringFromEnv({ SCOUTRA_MASTER_KEY: k1, SCOUTRA_MASTER_KEY_VERSION: 1 });
    const O = await seedOrgAndOwner(h!.auth, 'rotation');
    const ctx = { orgId: O.orgId, purpose: 'api_credential:serper' };
    const sealed = encryptSecret('cle-fictive-123456', ctx, old);
    await withTenant(h!.app.db, O, (tx) =>
      tx.insert(schema.apiCredentials).values({
        organizationId: O.orgId,
        provider: 'serper',
        label: 'test',
        ciphertext: sealed.ciphertext,
        wrappedDek: sealed.wrappedDek,
        keyVersion: 1,
        last4: '3456',
      }),
    );
    const both = keyringFromEnv({
      SCOUTRA_MASTER_KEY: k2,
      SCOUTRA_MASTER_KEY_VERSION: 2,
      SCOUTRA_MASTER_KEY_PREVIOUS: `1:${k1}`,
    });
    expect(decryptSecret(sealed, ctx, both)).toBe('cle-fictive-123456');
    expect((await rewrapAll(h!.app.db, both)).rewrapped).toBeGreaterThanOrEqual(1);
    const [row] = await withTenant(h!.app.db, O, (tx) => tx.select().from(schema.apiCredentials));
    const fresh = keyringFromEnv({ SCOUTRA_MASTER_KEY: k2, SCOUTRA_MASTER_KEY_VERSION: 2 });
    const next: EncryptedSecret = {
      v: 1,
      keyVersion: row!.keyVersion,
      wrappedDek: row!.wrappedDek,
      ciphertext: row!.ciphertext,
    };
    expect(decryptSecret(next, ctx, fresh)).toBe('cle-fictive-123456');
    expect((await rewrapAll(h!.app.db, both)).rewrapped).toBe(0);
  });
});
