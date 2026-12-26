/** Tâches de la plateforme : livraisons de webhooks et enrichissements en masse. */
import { dueWebhookDeliveries } from '@scoutra/db';
import { deliverWebhook, runBulkBatch } from '@scoutra/platform';
import {
  Deferred,
  bulkRunJob,
  publishTenantJob,
  webhookDeliverJob,
  workTenant,
} from '@scoutra/queue';
import type { CampaignDeps } from './campaign';

export async function registerPlatformWorkers(
  deps: CampaignDeps,
  everyMs = 5000,
): Promise<() => void> {
  const { boss, db, keyring, hashKey, mode } = deps;
  await workTenant(
    boss,
    db,
    webhookDeliverJob,
    (p) => deliverWebhook(db, { orgId: p.organizationId, deliveryId: p.deliveryId, keyring }),
    { localConcurrency: 4 },
  );
  await workTenant(boss, db, bulkRunJob, async (p) => {
    const r = await runBulkBatch({ db, mode, keyring, hashKey }, p.organizationId, p.jobId);
    return r === 'more' ? new Deferred(1) : r;
  });
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      for (const d of await dueWebhookDeliveries(db))
        await publishTenantJob(
          boss,
          db,
          webhookDeliverJob,
          { organizationId: d.organizationId, deliveryId: d.deliveryId },
          {
            refType: 'webhook_delivery',
            refId: d.deliveryId,
            singletonKey: `hook:${d.deliveryId}`,
          },
        );
    } catch (err) {
      console.error('[worker] webhooks :', err instanceof Error ? err.message : 'erreur');
    } finally {
      running = false;
    }
  };
  const t = setInterval(() => void tick(), everyMs);
  return () => clearInterval(t);
}
