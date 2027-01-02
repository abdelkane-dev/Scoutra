import {
  PLANS,
  addMonths,
  cycleAt,
  monthlyGrantFor,
  monthsCovering,
  type PlanCode,
} from '@scoutra/billing';
import { AppError } from '@scoutra/core';
import {
  appendLedgerEntry,
  and,
  eq,
  gt,
  inArray,
  operatorCheckPlan,
  operatorRecord,
  schema,
  withTenant,
  writeAudit,
  type Database,
  type Transaction,
} from '@scoutra/db';
import { applyBillingEventTx } from './billing-events';

/** Ancienneté maximale d'une date de début (paiement reçu avec retard). */
export const MAX_BACKDATE_DAYS = 31;

export type OperatorPlanRequest = {
  operatorId: string;
  orgId: string;
  /** Clé d'idempotence fournie par l'interface. */
  requestId: string;
  reason: string;
} & (
  | {
      action: 'assign';
      plan: PlanCode;
      seats?: number;
      startsAt?: Date;
      months?: number;
      reference?: string;
    }
  | { action: 'renew'; months: number; reference: string }
  | { action: 'cancel'; when: 'now' | 'period_end' }
);

export interface OperatorPlanResult {
  /** Faux si la même demande (`requestId`) avait déjà été appliquée. */
  applied: boolean;
  plan: PlanCode;
  status: 'active' | 'canceled';
  periodStart: Date | null;
  periodEnd: Date | null;
  contractEnd: Date | null;
}

async function current(tx: Transaction) {
  const [s] = await tx.select().from(schema.subscriptions).for('update');
  return s;
}

/** Retire les crédits de forfait encore disponibles (changement de formule, résiliation). */
async function revokePlanCredits(tx: Transaction, orgId: string, key: string, now: Date) {
  const b = schema.creditBuckets;
  const open = await tx
    .select({ id: b.id, remainingMc: b.remainingMc })
    .from(b)
    .where(and(inArray(b.origin, ['plan', 'rollover']), gt(b.remainingMc, 0), gt(b.expiresAt, now)))
    .for('update');
  for (const bucket of open) {
    await tx.update(b).set({ remainingMc: 0 }).where(eq(b.id, bucket.id));
    await appendLedgerEntry(tx, {
      orgId,
      delta: -bucket.remainingMc,
      reason: 'expire',
      idempotencyKey: `revoke:${key}:${bucket.id}`,
      refType: 'credit_bucket',
      refId: bucket.id,
    });
  }
}

function result(s: Awaited<ReturnType<typeof current>>, applied: boolean): OperatorPlanResult {
  const live = !!s && s.status !== 'canceled';
  return {
    applied,
    plan: live ? (s.plan as PlanCode) : 'free',
    status: live ? 'active' : 'canceled',
    periodStart: s?.periodStart ?? null,
    periodEnd: s?.periodEnd ?? null,
    contractEnd: s?.contractEnd ?? null,
  };
}

/**
 * Attribution, renouvellement ou résiliation manuels d'une formule (paiement hors ligne). Passe
 * par les MÊMES événements de facturation qu'un futur prestataire ; contrôles opérateur, journal
 * opérateur et audit de l'organisation dans la même transaction (un refus annule tout).
 */
export async function applyOperatorPlan(
  db: Database,
  req: OperatorPlanRequest,
  now = new Date(),
): Promise<OperatorPlanResult> {
  const { orgId, operatorId } = req;
  return withTenant(db, { orgId, userId: operatorId }, async (tx) => {
    const [org] = await tx.select({ id: schema.organizations.id }).from(schema.organizations);
    if (!org) throw new AppError('not_found');
    const eventId = `manual:${req.requestId}`;
    const s = await current(tx);
    const [seen] = await tx
      .select({ id: schema.billingEvents.id })
      .from(schema.billingEvents)
      .where(eq(schema.billingEvents.eventId, eventId));
    if (seen) {
      // Rejeu : rien n'est réappliqué, mais l'opérateur est revérifié.
      await operatorRecord(tx, operatorId, 'plan.replayed', orgId, { requestId: req.requestId });
      return result(s, false);
    }
    const live = s && s.status !== 'canceled' ? s : null;
    const ended = live?.provider === 'manual' && (live.contractEnd ?? live.periodEnd) <= now;
    // Un abonnement géré par un prestataire de paiement se modifie chez le prestataire.
    if (live && live.provider !== 'manual') throw new AppError('conflict', 'provider_managed');
    const base = { organizationId: orgId, occurredAt: now.toISOString(), eventId };
    const log: Record<string, unknown> = { reason: req.reason, requestId: req.requestId };
    let action: 'plan.assigned' | 'plan.renewed' | 'plan.canceled';
    let credits = 0;

    if (req.action === 'cancel' || (req.action === 'assign' && req.plan === 'free')) {
      if (!live) throw new AppError('conflict', 'no_subscription');
      action = 'plan.canceled';
      const when = req.action === 'cancel' ? req.when : 'now';
      log.when = when;
      log.plan = live.plan;
      if (when === 'now') {
        await applyBillingEventTx(tx, { ...base, type: 'subscription.canceled' });
        await revokePlanCredits(tx, orgId, req.requestId, now);
      } else {
        await applyBillingEventTx(tx, {
          ...base,
          type: 'subscription.contract_changed',
          contractEnd: live.periodEnd.toISOString(),
        });
      }
    } else if (req.action === 'renew') {
      if (!live || ended || !live.contractStart || !live.contractEnd)
        throw new AppError('conflict', 'no_subscription');
      action = 'plan.renewed';
      const total = monthsCovering(live.contractStart, live.contractEnd) + req.months;
      const contractEnd = addMonths(live.contractStart, total);
      const plan = PLANS[live.plan as keyof typeof PLANS];
      credits = monthlyGrantFor(plan, live.seats) * req.months;
      Object.assign(log, {
        plan: live.plan,
        months: req.months,
        reference: req.reference,
        contractEnd: contractEnd.toISOString(),
      });
      await applyBillingEventTx(tx, {
        ...base,
        type: 'subscription.contract_changed',
        contractEnd: contractEnd.toISOString(),
        providerRef: req.reference,
      });
    } else {
      const plan = PLANS[req.plan];
      const code = req.plan as Exclude<PlanCode, 'free'>;
      const seats = req.seats ?? plan.includedSeats;
      const months = req.months ?? 1;
      const start = req.startsAt ?? now;
      if (seats < 1 || (plan.extraSeatPriceUsd === null && seats !== plan.includedSeats))
        throw new AppError('invalid_input', 'seats');
      if (!req.reference) throw new AppError('invalid_input', 'reference');
      if (start > now || now.getTime() - start.getTime() > MAX_BACKDATE_DAYS * 86_400_000)
        throw new AppError('invalid_input', 'start_date');
      const contractEnd = addMonths(start, months);
      const period = cycleAt(start, contractEnd, now);
      if (contractEnd <= now) throw new AppError('invalid_input', 'start_date');
      // Même formule encore en cours : la prolonger (« renouveler »), pas la recréer.
      if (live && !ended && live.plan === code && live.seats === seats)
        throw new AppError('conflict', 'already_active');
      action = 'plan.assigned';
      credits = monthlyGrantFor(plan, seats) * months;
      Object.assign(log, {
        plan: code,
        previousPlan: live?.plan ?? 'free',
        seats,
        months,
        reference: req.reference,
        contractStart: start.toISOString(),
        contractEnd: contractEnd.toISOString(),
      });
      if (live) await revokePlanCredits(tx, orgId, req.requestId, now);
      const outcome = await applyBillingEventTx(tx, {
        ...base,
        type: 'subscription.activated',
        plan: code,
        seats,
        periodStart: period.start.toISOString(),
        periodEnd: period.end.toISOString(),
        providerRef: req.reference,
        provider: 'manual',
        contractEnd: contractEnd.toISOString(),
      });
      // « stale » : un événement plus récent existe ; « duplicate » : période déjà créditée.
      if (outcome !== 'applied') throw new AppError('conflict', 'retry_later');
    }

    // La dernière écriture vérifie l'opérateur en base : un refus annule tout.
    const check = await operatorCheckPlan(tx, operatorId, orgId, credits);
    if (check === 'own_organization') throw new AppError('conflict', 'own_organization');
    if (check === 'daily_cap') throw new AppError('quota_exceeded', 'daily_cap');
    await operatorRecord(tx, operatorId, action, orgId, { ...log, credits });
    await writeAudit(tx, {
      orgId,
      actorType: 'user',
      actorUserId: operatorId,
      action: `operator.${action.replace('.', '_')}`,
      targetType: 'organization',
      targetId: orgId,
      metadata: log,
    });
    return result(await current(tx), true);
  });
}
