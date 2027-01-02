import http from 'node:http';
import { loadEnv, workerEnvSchema } from '@scoutra/config';
import { assertRlsEnforcedRole, createDb } from '@scoutra/db';
import { createLlmClient } from '@scoutra/ai';
import { createEmailSender } from '@scoutra/auth/email';
import { normalizePhones } from '@scoutra/platform';
import { createBoss, pingJob, work } from '@scoutra/queue';
import {
  createCampaignDeps,
  registerCampaignWorkers,
  registerSequenceWorker,
  startCampaignSweeper,
} from './campaign';
import { handlePing } from './handlers/ping';
import { startNotificationSender } from './notifications';
import { registerPlatformWorkers } from './platform';
import { startRetentionPurge } from './retention';
import { startManualRenewals } from './renewals';
import { licenseCheckFromEnv } from './license';

async function main() {
  const env = loadEnv(workerEnvSchema);
  const handle = createDb(env.DATABASE_URL, { max: 10, applicationName: 'scoutra-worker' });
  const role = await assertRlsEnforcedRole(handle.pool);

  const boss = createBoss(env.DATABASE_URL, { supervise: true });
  boss.on('error', (err: Error) => console.error('[worker] erreur pg-boss :', err.message));
  await boss.start();
  await work(boss, pingJob, (payload, { jobId }) => handlePing(handle.db, payload, jobId));
  const llm = createLlmClient(env);
  const campaignDeps = createCampaignDeps({ env, db: handle.db, boss, llm });
  const phones = await normalizePhones(handle.db, campaignDeps.keyring, campaignDeps.hashKey);
  if (phones)
    console.info(`[worker] numéros normalisés : ${phones.updated}, retirés : ${phones.removed}`);
  await registerCampaignWorkers(campaignDeps);
  const stopSweeper = startCampaignSweeper(campaignDeps);
  const stopSequences = await registerSequenceWorker(campaignDeps);
  const stopRetention = startRetentionPurge(handle.db);
  const stopRenewals = startManualRenewals(handle.db);
  const stopPlatform = await registerPlatformWorkers(
    campaignDeps,
    {
      db: handle.db,
      keyring: campaignDeps.keyring,
      hashKey: campaignDeps.hashKey,
      baseUrl: env.BETTER_AUTH_URL ?? 'http://localhost:3000',
      env: process.env,
      mode: env.SCOUTRA_MODE,
    },
    { license: licenseCheckFromEnv(env) },
  );
  // Emails de notification : seulement si l'URL publique est connue et un transport possible.
  const emails =
    env.BETTER_AUTH_URL && (env.RESEND_API_KEY || env.NODE_ENV !== 'production')
      ? startNotificationSender({
          db: handle.db,
          email: createEmailSender(env),
          appUrl: env.BETTER_AUTH_URL,
          hashKey: campaignDeps.hashKey,
        })
      : undefined;
  if (!llm.available)
    console.warn(
      '[worker] aucun modèle d’IA configuré : interprétation heuristique et messages modèles (mode dégradé)',
    );

  let healthy = true;
  const health = http.createServer((req, res) => {
    if (req.url === '/healthz') {
      res
        .writeHead(healthy ? 200 : 503, { 'content-type': 'text/plain' })
        .end(healthy ? 'ok' : 'arrêt');
      return;
    }
    res.writeHead(404).end();
  });
  health.listen(env.WORKER_HEALTH_PORT, '0.0.0.0');
  console.info(`[worker] démarré (rôle ${role}), santé sur :${env.WORKER_HEALTH_PORT}/healthz`);

  const shutdown = async (signal: string) => {
    healthy = false;
    stopSweeper();
    stopSequences();
    stopRetention();
    stopRenewals();
    stopPlatform();
    emails?.();
    console.info(`[worker] ${signal} reçu, arrêt propre…`);
    await boss.stop({ graceful: true, timeout: 20_000 });
    await handle.close();
    health.close();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
