/** Bus d'événements : outbox, ordre par prospect, reprises, file des échecs, ajout seul. */
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { dueEventDeliveries, eq, schema, sql, withTenant } from '@scoutra/db';
import { PermanentDeliveryError, RetryLaterError, emitEvent, processDelivery } from '../src/outbox';
import { expectPgError, handles, seedOrgAndOwner } from '../../db/test/helpers';

const info = inject('db');

describe.skipIf(!info.available)('bus d’événements', () => {
  let h: ReturnType<typeof handles>;
  let O: { orgId: string; userId: string };
  let prospectId: string;
  const d = schema.eventDeliveries;

  const T = <R>(fn: Parameters<typeof withTenant<R>>[2]) => withTenant(h.app.db, O, fn);
  const rows = () => T((tx) => tx.select().from(d).orderBy(d.eventId));

  beforeAll(async () => {
    h = handles(info);
    O = await seedOrgAndOwner(h.auth, 'bus', 'SN');
    const [p] = await T((tx) =>
      tx
        .insert(schema.prospects)
        .values({
          organizationId: O.orgId,
          kind: 'company',
          prospectingModel: 'b2b',
          displayName: 'Bus SARL',
          countryCode: 'SN',
          dedupeKey: `bus-${O.orgId}`,
          ownerUserId: O.userId,
        })
        .returning({ id: schema.prospects.id }),
    );
    prospectId = p!.id;
  });
  afterAll(async () => {
    if (h) await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  it('écrit l’événement et sa livraison avec la transaction ; rien après annulation', async () => {
    await expect(
      T(async (tx) => {
        await emitEvent(tx, O.orgId, 'meeting.booked', { prospectId });
        throw new Error('annulé');
      }),
    ).rejects.toThrow('annulé');
    expect(await rows()).toHaveLength(0);

    await T((tx) => emitEvent(tx, O.orgId, 'meeting.booked', { prospectId }, { dedupeKey: 'm1' }));
    await T((tx) => emitEvent(tx, O.orgId, 'meeting.booked', { prospectId }, { dedupeKey: 'm1' }));
    expect(await rows()).toMatchObject([{ consumer: 'notifications', orderingKey: prospectId }]);
  });

  it('ordre par prospect, reprise, file des échecs', async () => {
    await T((tx) => emitEvent(tx, O.orgId, 'meeting.booked', { prospectId }));
    const [first, second] = await rows();
    // La plus ancienne seulement est proposée au répartiteur.
    const due = (await dueEventDeliveries(h.app.db)).filter((x) => x.organizationId === O.orgId);
    expect(due.map((x) => x.deliveryId)).toEqual([first!.id]);

    const run = (id: string, io: () => Promise<void>, now = new Date(Date.now() + 1000)) =>
      processDelivery(h.app.db, { orgId: O.orgId, deliveryId: id, handlers: () => ({ io }), now });
    expect(await run(second!.id, async () => undefined)).toBe('skipped');

    expect(
      await run(first!.id, async () => {
        throw new RetryLaterError(30);
      }),
    ).toBe('retry');
    expect((await rows())[0]).toMatchObject({ attempts: 0, lastError: 'rate_limited' });

    const later = new Date(Date.now() + 60_000);
    expect(
      await run(
        first!.id,
        async () => {
          throw new PermanentDeliveryError('refused');
        },
        later,
      ),
    ).toBe('dead');
    // Un échec définitif ne bloque pas la suite.
    expect(await run(second!.id, async () => undefined, later)).toBe('done');
    expect((await rows()).map((r) => r.state)).toEqual(['dead', 'done']);
    // Déjà traitée : rien n'est refait.
    expect(await run(second!.id, async () => undefined, later)).toBe('skipped');
  });

  it('automatisations abonnées au bus, sans boucle', async () => {
    await T((tx) =>
      tx.insert(schema.automations).values([
        {
          organizationId: O.orgId,
          name: 'gagné',
          trigger: 'stage_changed',
          triggerArg: 'meeting',
          action: 'move_stage',
          actionArg: 'won',
        },
        {
          organizationId: O.orgId,
          name: 'boucle',
          trigger: 'stage_changed',
          triggerArg: 'won',
          action: 'move_stage',
          actionArg: 'lost',
        },
      ]),
    );
    await T((tx) =>
      emitEvent(tx, O.orgId, 'prospect.stage_changed', { prospectId, stage: 'meeting' }),
    );
    const [p] = await T((tx) =>
      tx.select().from(schema.prospects).where(eq(schema.prospects.id, prospectId)),
    );
    expect(p!.stageKey).toBe('won');
    const events = await T((tx) =>
      tx.select().from(schema.domainEvents).where(eq(schema.domainEvents.origin, 'automation')),
    );
    expect(events).toHaveLength(1);
  });

  it('journal en ajout seul et isolé par organisation', async () => {
    await expectPgError(
      T((tx) => tx.execute(sql`delete from domain_events`)),
      ['42501'],
    );
    await expectPgError(
      T((tx) => tx.execute(sql`update domain_events set type = 'x'`)),
      ['42501'],
    );
    const other = await seedOrgAndOwner(h.auth, 'bus-other', 'SN');
    expect(
      await withTenant(h.app.db, other, (tx) => tx.select().from(schema.domainEvents)),
    ).toHaveLength(0);
  });
});
