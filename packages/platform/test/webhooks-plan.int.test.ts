/** Webhooks de l'interface : suspendus quand l'offre ne les comprend plus, réactivables ensuite. */
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createKeyring } from '@scoutra/crypto';
import { grantCredits, schema, withTenant } from '@scoutra/db';
import { createWebhook, deliverWebhook, listWebhooks, patchWebhook } from '../src/webhooks';
import { handles, seedOrgAndOwner } from '../../db/test/helpers';

const info = inject('db');
const keyring = createKeyring(1, { 1: randomBytes(32).toString('base64') });

describe.skipIf(!info.available)('webhooks et changement d’offre', () => {
  let h: ReturnType<typeof handles>;
  beforeAll(() => {
    h = handles(info);
  });
  afterAll(async () => {
    if (h) await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  it('suspendu en offre gratuite, sans envoi ; réactivation après remontée seulement', async () => {
    // Organisation sans essai ni abonnement : offre gratuite.
    const O = await seedOrgAndOwner(h.auth, 'hook-plan', 'SN');
    const input = { url: 'https://hooks.example.org/z', events: ['credits.low' as const] };
    const make = (mode: 'saas' | 'license') =>
      withTenant(h.app.db, O, (tx) => createWebhook(tx, { ...O, keyring, mode }, input));
    await expect(make('saas')).rejects.toMatchObject({ code: 'plan_required' });

    // Créé sous une offre qui l'autorisait, puis rétrogradation.
    const { webhook } = await make('license');
    const [delivery] = await withTenant(h.app.db, O, (tx) =>
      tx
        .insert(schema.webhookDeliveries)
        .values({ organizationId: O.orgId, webhookId: webhook.id, event: 'credits.low' })
        .returning(),
    );
    let sent = 0;
    const outcome = await deliverWebhook(h.app.db, {
      orgId: O.orgId,
      deliveryId: delivery!.id,
      keyring,
      mode: 'saas',
      send: async () => (sent++, 200),
      now: new Date(Date.now() + 1000),
    });
    expect([outcome, sent]).toEqual(['skipped', 0]);
    const list = () => withTenant(h.app.db, O, listWebhooks);
    expect((await list())[0]).toMatchObject({ enabled: false, disabledReason: 'plan' });

    const enable = () =>
      withTenant(h.app.db, O, (tx) =>
        patchWebhook(tx, { ...O, mode: 'saas' }, webhook.id, { enabled: true }),
      );
    await expect(enable()).rejects.toMatchObject({ code: 'plan_required' });
    await withTenant(h.app.db, O, (tx) =>
      grantCredits(tx, {
        orgId: O.orgId,
        origin: 'pack',
        amountMc: 1000,
        expiresAt: new Date(Date.now() + 864e5),
        ref: 'upgrade',
      }),
    );
    expect(await enable()).toMatchObject({ enabled: true, disabledReason: null });
  });
});
