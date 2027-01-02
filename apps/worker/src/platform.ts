/** Tâches de la plateforme : livraisons de webhooks et enrichissements en masse. */
import { dueEventDeliveries, dueMissions, dueTasks, dueWebhookDeliveries } from '@scoutra/db';
import {
  announceDueTask,
  deliverWebhook,
  dispatchDelivery,
  runBulkBatch,
  runMission,
  runSync,
  runTableBatch,
  type HubDeps,
  type MissionLicenseCheck,
} from '@scoutra/platform';
import {
  Deferred,
  bulkRunJob,
  connectorSyncJob,
  eventDispatchJob,
  missionRunJob,
  tableRunJob,
  publishTenantJob,
  webhookDeliverJob,
  workTenant,
} from '@scoutra/queue';
import type { CampaignDeps } from './campaign';

export async function registerPlatformWorkers(
  deps: CampaignDeps,
  hub: HubDeps,
  opts: { everyMs?: number; license?: MissionLicenseCheck } = {},
): Promise<() => void> {
  const everyMs = opts.everyMs ?? 5000;
  const { boss, db, keyring, hashKey, mode } = deps;
  await workTenant(boss, db, connectorSyncJob, (p) =>
    runSync(hub, p.organizationId, {
      runId: p.runId,
      kind: p.kind,
      prospectIds: p.prospectIds,
    }),
  );
  await workTenant(
    boss,
    db,
    webhookDeliverJob,
    (p) => deliverWebhook(db, { orgId: p.organizationId, deliveryId: p.deliveryId, keyring, mode }),
    { localConcurrency: 4 },
  );
  await workTenant(
    boss,
    db,
    eventDispatchJob,
    (p) => dispatchDelivery(db, { orgId: p.organizationId, deliveryId: p.deliveryId, hub }),
    { localConcurrency: 4 },
  );
  await workTenant(boss, db, bulkRunJob, async (p) => {
    const r = await runBulkBatch(
      { db, mode, keyring, hashKey, verify: deps.verify },
      p.organizationId,
      p.jobId,
    );
    return r === 'more' ? new Deferred(1) : r;
  });
  await workTenant(boss, db, missionRunJob, (p) =>
    runMission({ db, boss, mode, license: opts.license }, p.organizationId, p.missionId),
  );
  await workTenant(boss, db, tableRunJob, async (p) => {
    const r = await runTableBatch(
      { db, mode, keyring, hashKey, llm: deps.llm, verify: deps.verify },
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
      for (const t of await dueTasks(db)) await announceDueTask(db, t.organizationId, t.taskId);
      for (const e of await dueEventDeliveries(db))
        await publishTenantJob(
          boss,
          db,
          eventDispatchJob,
          { organizationId: e.organizationId, deliveryId: e.deliveryId },
          {
            refType: 'event_delivery',
            refId: e.deliveryId,
            singletonKey: `event:${e.deliveryId}`,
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
