import { runManualRenewals } from '@scoutra/queue';
import type { Database } from '@scoutra/db';

/** Toutes les 5 min : périodes suivantes et fins d'engagement des formules payées hors ligne. */
export function startManualRenewals(db: Database, everyMs = 300_000): () => void {
  const tick = async () => {
    try {
      await runManualRenewals(db);
    } catch (err) {
      console.error(
        '[worker] abonnements hors ligne :',
        err instanceof Error ? err.message : 'erreur',
      );
    }
  };
  const t = setInterval(() => void tick(), everyMs);
  void tick();
  return () => clearInterval(t);
}
