/** Répartition des livraisons d'événements vers les consommateurs asynchrones (worker). */
import {
  emitEvent,
  notificationsConsumer,
  processDelivery,
  type ConsumerHandler,
} from '@scoutra/crm';
import { eq, schema, withTenant, type Database } from '@scoutra/db';
import { connectorConsumer } from './hub/engine';
import type { HubDeps } from './hub/core';

export type ConsumerResolver = (consumer: string) => ConsumerHandler | undefined;

/** Consommateurs asynchrones : notifications et connexions de l'organisation. */
export const consumers =
  (hub?: HubDeps): ConsumerResolver =>
  (c) => {
    if (c === 'notifications') return notificationsConsumer;
    return hub && c.startsWith('connector:') ? connectorConsumer(hub) : undefined;
  };

export const dispatchDelivery = (
  db: Database,
  o: { orgId: string; deliveryId: string; hub?: HubDeps },
) =>
  processDelivery(db, {
    orgId: o.orgId,
    deliveryId: o.deliveryId,
    handlers: consumers(o.hub),
  });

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
