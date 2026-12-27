/** Répartition des livraisons d'événements vers les consommateurs asynchrones (worker). */
import {
  emitEvent,
  notificationsConsumer,
  processDelivery,
  type ConsumerHandler,
} from '@scoutra/crm';
import { eq, inArray, schema, withTenant, type Database } from '@scoutra/db';
import { connectorConsumer } from './hub/engine';
import type { HubDeps } from './hub/core';
import { purgeConsumer } from './purge';

export type ConsumerResolver = (consumer: string) => ConsumerHandler | undefined;

/** Consommateurs asynchrones : notifications, purge des copies, connexions. */
export const consumers =
  (hub?: HubDeps): ConsumerResolver =>
  (c) => {
    if (c === 'notifications') return notificationsConsumer;
    if (!hub) return undefined;
    if (c === 'purge') return purgeConsumer(hub);
    return c.startsWith('connector:') ? connectorConsumer(hub) : undefined;
  };

export async function dispatchDelivery(
  db: Database,
  o: { orgId: string; deliveryId: string; hub?: HubDeps },
) {
  const outcome = await processDelivery(db, {
    orgId: o.orgId,
    deliveryId: o.deliveryId,
    handlers: consumers(o.hub),
  });
  if (outcome === 'dead') await alertDeadPurge(db, o.orgId, o.deliveryId);
  return outcome;
}

/** Une purge abandonnée laisse des copies : les administrateurs sont prévenus. */
async function alertDeadPurge(db: Database, orgId: string, deliveryId: string) {
  await withTenant(db, { orgId }, async (tx) => {
    const d = schema.eventDeliveries;
    const [row] = await tx.select({ consumer: d.consumer }).from(d).where(eq(d.id, deliveryId));
    if (row?.consumer !== 'purge') return;
    const admins = await tx
      .select({ userId: schema.members.userId })
      .from(schema.members)
      .where(inArray(schema.members.role, ['owner', 'admin']));
    if (admins.length)
      await tx.insert(schema.notifications).values(
        admins.map((a) => ({
          organizationId: orgId,
          userId: a.userId,
          title: 'Effacement à terminer : le nettoyage des copies a échoué',
          link: '/integrations',
        })),
      );
  });
}

/** Tâche arrivée à échéance : annoncée une seule fois. */
export async function announceDueTask(db: Database, orgId: string, taskId: string) {
  await withTenant(db, { orgId }, async (tx) => {
    const [task] = await tx.select().from(schema.tasks).where(eq(schema.tasks.id, taskId));
    if (!task || task.status !== 'open') return;
    await emitEvent(
      tx,
      orgId,
      'task.due',
      { taskId, ...(task.prospectId ? { prospectId: task.prospectId } : {}) },
      { dedupeKey: `task.due:${taskId}` },
    );
  });
}
