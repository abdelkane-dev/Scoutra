import type { EmailSender } from '@scoutra/auth/email';
import { collectDigest, markNotified, unsubscribeToken } from '@scoutra/crm';
import { notificationTargets, withTenant, type Database } from '@scoutra/db';

export interface NotificationDeps {
  db: Database;
  email: EmailSender;
  appUrl: string;
  hashKey: Buffer;
  now?: () => Date;
}

/** Un passage : au plus un email regroupé par membre abonné ; curseur avancé après l'envoi. */
export async function sendNotificationDigests(deps: NotificationDeps) {
  const base = new URL(deps.appUrl).origin;
  const out = { sent: 0, failed: 0 };
  for (const t of await notificationTargets(deps.db)) {
    const tenant = { orgId: t.organizationId, userId: t.userId };
    try {
      const d = await withTenant(deps.db, tenant, (tx) =>
        collectDigest(tx, t.userId, deps.now?.() ?? new Date()),
      );
      if (!d) continue;
      const token = unsubscribeToken(t.organizationId, t.userId, deps.hashKey);
      await deps.email.send({
        to: d.email,
        kind: 'notification',
        url: `${base}/home`,
        counts: d.counts,
        unsubscribeUrl: `${base}/api/email/unsubscribe?token=${token}`,
      });
      await withTenant(deps.db, tenant, (tx) => markNotified(tx, t.userId, d.until));
      out.sent++;
    } catch {
      out.failed++;
    }
  }
  return out;
}

export function startNotificationSender(deps: NotificationDeps, everyMs = 5 * 60_000): () => void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const r = await sendNotificationDigests(deps);
      if (r.failed) console.error(`[worker] notifications : ${r.failed} envoi(s) en échec`);
    } catch (err) {
      console.error('[worker] notifications :', err instanceof Error ? err.message : 'erreur');
    } finally {
      running = false;
    }
  };
  const t = setInterval(() => void tick(), everyMs);
  void tick();
  return () => clearInterval(t);
}
