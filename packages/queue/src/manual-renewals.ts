import { cycleAt } from '@scoutra/billing';
import { dueManualRenewals, schema, withTenant, type Database } from '@scoutra/db';
import { applyBillingEventTx } from './billing-events';

/**
 * Abonnements hors ligne : à la fin d'une période mensuelle, ouvre la suivante (mêmes crédits et
 * report qu'un renouvellement par prestataire) ou clôt l'abonnement si l'engagement est échu.
 * Idempotent : identifiants d'événement dérivés de la période.
 */
export async function runManualRenewals(db: Database, now = new Date()): Promise<number> {
  let done = 0;
  for (const orgId of await dueManualRenewals(db)) {
    const r = await withTenant(db, { orgId }, async (tx) => {
      const [s] = await tx.select().from(schema.subscriptions).for('update');
      if (!s || s.provider !== 'manual' || s.status !== 'active' || s.periodEnd > now) return null;
      const base = { organizationId: orgId, occurredAt: now.toISOString() };
      if (!s.contractStart || !s.contractEnd || s.contractEnd <= now)
        return applyBillingEventTx(tx, {
          ...base,
          type: 'subscription.canceled',
          eventId: `manual:end:${s.periodStart.toISOString()}`,
        });
      const next = cycleAt(s.contractStart, s.contractEnd, now);
      return applyBillingEventTx(tx, {
        ...base,
        type: 'subscription.renewed',
        eventId: `manual:cycle:${next.start.toISOString()}`,
        periodStart: next.start.toISOString(),
        periodEnd: next.end.toISOString(),
      });
    });
    if (r === 'applied') done++;
  }
  return done;
}
