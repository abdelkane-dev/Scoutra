/** Tâches de la plateforme : livraisons de webhooks et enrichissements en masse. */
import { dueMissions, dueWebhookDeliveries } from '@scoutra/db';
import { deliverWebhook, runBulkBatch, runMission, runTableBatch } from '@scoutra/platform';
import {
  Deferred,
  bulkRunJob,
  missionRunJob,
  tableRunJob,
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
    (p) => deliverWebhook(db, { orgId: p.organizationId, deliveryId: p.deliveryId, keyring, mode }),
    { localConcurrency: 4 },
  );
  await workTenant(boss, db, bulkRunJob, async (p) => {
    const r = await runBulkBatch({ db, mode, keyring, hashKey }, p.organizationId, p.jobId);
    return r === 'more' ? new Deferred(1) : r;
  });
  await workTenant(boss, db, missionRunJob, (p) =>
    runMission({ db, boss, mode }, p.organizationId, p.missionId),
  );
  await workTenant(boss, db, tableRunJob, async (p) => {
    const r = await runTableBatch(
      { db, mode, keyring, hashKey, llm: deps.llm },
      p.organizationId,
      p.columnId,
    );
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
      for (const m of await dueMissions(db))
        await publishTenantJob(
          boss,
          db,
          missionRunJob,
          { organizationId: m.organizationId, missionId: m.missionId },
          { refType: 'mission', refId: m.missionId, singletonKey: `mission:${m.missionId}` },
        );
    } catch (err) {
      console.error(
        '[worker] webhooks et missions :',
        err instanceof Error ? err.message : 'erreur',
      );
    } finally {
      running = false;
    }
  };
  const t = setInterval(() => void tick(), everyMs);
  return () => clearInterval(t);
}
