/** Répartition des livraisons d'événements vers les consommateurs asynchrones (worker). */
import {
  emitEvent,
  notificationsConsumer,
  processDelivery,
  type ConsumerHandler,
} from '@scoutra/crm';
import { eq, schema, withTenant, type Database } from '@scoutra/db';

export type ConsumerResolver = (consumer: string) => ConsumerHandler | undefined;

export const builtinConsumers: ConsumerResolver = (c) =>
  c === 'notifications' ? notificationsConsumer : undefined;

export const dispatchDelivery = (
  db: Database,
  o: { orgId: string; deliveryId: string; handlers?: ConsumerResolver },
) => processDelivery(db, { ...o, handlers: o.handlers ?? builtinConsumers });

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
