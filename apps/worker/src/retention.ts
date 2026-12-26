import { purgeExpired, runRightsPurge } from '@scoutra/crm';
import { expiredBulkOrgs, purgeDomainEvents, type Database } from '@scoutra/db';
import { BULK_RETENTION_DAYS, purgeBulkJobs } from '@scoutra/platform';

/** Purge par durée de conservation : au démarrage puis toutes les 6 heures. */
export function startRetentionPurge(db: Database, everyMs = 6 * 3_600_000): () => void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      // Droits des sources d'abord : contenus non conservables retirés (idempotent).
      for (const orgId of await expiredBulkOrgs(db, BULK_RETENTION_DAYS))
        await purgeBulkJobs(db, orgId);
      const purged = await runRightsPurge(db);
      if (purged) console.info(`[worker] droits des sources : ${purged} fiche(s) nettoyée(s)`);
      await purgeDomainEvents(db);
      const r = await purgeExpired(db);
      if (r.delivered || r.undelivered || r.failed)
        console.info(
          `[worker] conservation : ${r.delivered} livrés et ${r.undelivered} écartés supprimés, ${r.failed} échec(s)`,
        );
    } catch (err) {
      console.error(
        '[worker] purge de conservation :',
        err instanceof Error ? err.message : 'erreur',
      );
    } finally {
      running = false;
    }
  };
  const t = setInterval(() => void tick(), everyMs);
  void tick();
  return () => clearInterval(t);
}
