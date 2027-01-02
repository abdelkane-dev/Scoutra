import {
  MILLICREDITS_PER_CREDIT,
  PACKS,
  PLANS,
  billingEventSchema,
  monthlyGrantFor,
  type BillingEvent,
} from '@scoutra/billing';
import {
  and,
  appendLedgerEntry,
  desc,
  eq,
  grantCredits,
  gt,
  inArray,
  schema,
  sql,
  withTenant,
  type Database,
  type SQL,
  type Transaction,
} from '@scoutra/db';

/**
 * Applique un événement de paiement VÉRIFIÉ (signature contrôlée par l'adaptateur du
 * prestataire) : idempotent grâce aux références des portefeuilles (`plan:<période>`,
 * `pack:<eventId>`…) — un webhook rejoué ne crédite jamais deux fois.
 */
export async function applyBillingEvent(
  db: Database,
  input: BillingEvent,
): Promise<'applied' | 'duplicate' | 'stale'> {
  const e = billingEventSchema.parse(input);
  return withTenant(db, { orgId: e.organizationId }, (tx) => applyBillingEventTx(tx, e));
}

/**
 * Même traitement dans une transaction `withTenant` déjà ouverte : l'attribution manuelle de
 * l'opérateur y ajoute ses contrôles et son audit (tout ou rien).
 */
export async function applyBillingEventTx(
  tx: Transaction,
  input: BillingEvent,
): Promise<'applied' | 'duplicate' | 'stale'> {
  const e = billingEventSchema.parse(input);
  const orgId = e.organizationId;
  const occurredAt = new Date(e.occurredAt);
  // Idempotence (constat 9) : un même événement n'est traité qu'une fois, quel qu'en soit le type.
  const [first] = await tx
    .insert(schema.billingEvents)
    .values({
      organizationId: orgId,
      eventId: e.eventId,
      type: e.type,
      occurredAt,
      outcome: 'applied',
    })
    .onConflictDoNothing({
      target: [schema.billingEvents.organizationId, schema.billingEvents.eventId],
    })
    .returning({ id: schema.billingEvents.id });
  if (!first) return 'duplicate';
  if (e.type === 'payment.reversed') return applyReversal(tx, e);
  if (e.type === 'pack.purchased') {
    const pack = PACKS.find((p) => p.code === e.pack)!;
    const expiresAt = new Date();
    expiresAt.setUTCMonth(expiresAt.getUTCMonth() + pack.validityMonths);
    const ok = await grantCredits(tx, {
      orgId,
      origin: 'pack',
      amountMc: pack.credits * (e.quantity ?? 1) * MILLICREDITS_PER_CREDIT,
      expiresAt,
      ref: `pack:${e.paymentRef ?? e.eventId}`,
    });
    return ok ? 'applied' : 'duplicate';
  }
  const [current] = await tx.select().from(schema.subscriptions);
  // Ordre : un événement d'abonnement plus ancien que le dernier appliqué est ignoré.
  if (current?.lastEventAt && occurredAt <= current.lastEventAt) return 'stale';
  // Événement d'un autre abonnement (ancien, ou remplacé par une attribution manuelle).
  if (
    e.type !== 'subscription.activated' &&
    e.type !== 'subscription.contract_changed' &&
    e.providerRef &&
    current &&
    current.providerRef !== e.providerRef
  )
    return 'stale';
  if (e.type === 'subscription.past_due' || e.type === 'subscription.on_hold') {
    if (!current || current.status === 'canceled') return 'stale';
    await tx.update(schema.subscriptions).set({
      status: e.type === 'subscription.past_due' ? 'past_due' : 'on_hold',
      lastEventAt: occurredAt,
      updatedAt: sql`now()`,
    });
    return 'applied';
  }
  if (e.type === 'subscription.canceled') {
    await tx
      .update(schema.subscriptions)
      .set({ status: 'canceled', lastEventAt: occurredAt, updatedAt: sql`now()` });
    return 'applied';
  }
  if (e.type === 'subscription.contract_changed') {
    if (!current || current.status === 'canceled') return 'stale';
    await tx.update(schema.subscriptions).set({
      contractEnd: new Date(e.contractEnd),
      ...(e.providerRef ? { providerRef: e.providerRef } : {}),
      lastEventAt: occurredAt,
      updatedAt: sql`now()`,
    });
    return 'applied';
  }
  const periodStart = new Date(e.periodStart);
  const periodEnd = new Date(e.periodEnd);
  if (e.type === 'subscription.activated') {
    const contract = {
      provider: e.provider ?? 'provider',
      contractStart: e.contractEnd ? periodStart : null,
      contractEnd: e.contractEnd ? new Date(e.contractEnd) : null,
    };
    await tx
      .insert(schema.subscriptions)
      .values({
        organizationId: orgId,
        plan: e.plan,
        status: 'active',
        seats: e.seats,
        periodStart,
        periodEnd,
        ...contract,
        providerRef: e.providerRef,
        lastEventAt: occurredAt,
      })
      .onConflictDoUpdate({
        target: schema.subscriptions.organizationId,
        set: {
          plan: e.plan,
          status: 'active',
          seats: e.seats,
          periodStart,
          periodEnd,
          ...contract,
          providerRef: e.providerRef,
          lastEventAt: occurredAt,
          updatedAt: sql`now()`,
        },
      });
  } else if (e.type === 'subscription.plan_changed') {
    return applyPlanChange(tx, e, current);
  } else {
    if (!current || current.status === 'canceled') return 'stale';
    if (periodStart <= current.periodStart) return 'stale'; // période déjà ouverte
    await tx.update(schema.subscriptions).set({
      status: 'active',
      periodStart,
      periodEnd,
      ...(e.plan ? { plan: e.plan } : {}),
      ...(e.seats ? { seats: e.seats } : {}),
      lastEventAt: occurredAt,
      updatedAt: sql`now()`,
    });
  }
  const [sub] = await tx.select().from(schema.subscriptions);
  const plan = PLANS[sub!.plan as keyof typeof PLANS];
  // Report : 50 % de l'octroi du forfait précédent, dans la limite de ce qui reste, un mois.
  if (e.type === 'subscription.renewed') {
    const [prev] = await tx
      .select()
      .from(schema.creditBuckets)
      .where(and(eq(schema.creditBuckets.origin, 'plan'), gt(schema.creditBuckets.remainingMc, 0)))
      .orderBy(desc(schema.creditBuckets.createdAt))
      .limit(1);
    const carry = prev
      ? Math.min(prev.remainingMc, Math.floor(prev.grantedMc * plan.rolloverRatio))
      : 0;
    if (prev && carry > 0) {
      await grantCredits(tx, {
        orgId,
        origin: 'rollover',
        amountMc: carry,
        expiresAt: new Date(periodEnd.getTime() + 30 * 86_400_000),
        ref: `rollover:${e.periodStart}`,
      });
    }
  }
  const ok = await grantCredits(tx, {
    orgId,
    origin: 'plan',
    amountMc: monthlyGrantFor(plan, sub!.seats) * MILLICREDITS_PER_CREDIT,
    expiresAt: periodEnd,
    // Attribution manuelle : une référence par événement (changer de formule le même jour crédite
    // bien la nouvelle ; l'ancienne est retirée par l'appelant).
    ref:
      e.type === 'subscription.activated' && e.provider === 'manual'
        ? `plan:${e.periodStart}:${e.eventId}`
        : `plan:${e.periodStart}`,
  });
  return ok ? 'applied' : 'duplicate';
}

type Subscription = typeof schema.subscriptions.$inferSelect;

/**
 * Changement d'offre en cours de période : les limites changent tout de suite. Montée en gamme :
 * seule la DIFFÉRENCE avec ce qui a déjà été octroyé sur la période est créditée (des
 * allers-retours ne cumulent rien). Baisse : les crédits déjà payés restent jusqu'à leur terme.
 */
async function applyPlanChange(
  tx: Transaction,
  e: Extract<BillingEvent, { type: 'subscription.plan_changed' }>,
  current: Subscription | undefined,
): Promise<'applied' | 'stale'> {
  if (!current || current.status === 'canceled') return 'stale';
  const periodEnd = new Date(e.periodEnd);
  await tx.update(schema.subscriptions).set({
    plan: e.plan,
    seats: e.seats,
    status: 'active',
    periodStart: new Date(e.periodStart),
    periodEnd,
    lastEventAt: new Date(e.occurredAt),
    updatedAt: sql`now()`,
  });
  const b = schema.creditBuckets;
  const open = await tx
    .select({ grantedMc: b.grantedMc })
    .from(b)
    .where(and(eq(b.origin, 'plan'), gt(b.expiresAt, new Date(e.occurredAt))));
  const already = open.reduce((t, x) => t + x.grantedMc, 0);
  const due = monthlyGrantFor(PLANS[e.plan], e.seats) * MILLICREDITS_PER_CREDIT - already;
  if (due > 0)
    await grantCredits(tx, {
      orgId: e.organizationId,
      origin: 'plan',
      amountMc: due,
      expiresAt: periodEnd,
      ref: `plan-change:${e.eventId}`,
    });
  return 'applied';
}

/** Retire ce qui reste des portefeuilles visés, avec une écriture au grand livre. */
export async function revokeBuckets(
  tx: Transaction,
  orgId: string,
  where: SQL,
  key: string,
): Promise<void> {
  const b = schema.creditBuckets;
  const open = await tx
    .select({ id: b.id, remainingMc: b.remainingMc })
    .from(b)
    .where(and(where, gt(b.remainingMc, 0), gt(b.expiresAt, new Date())))
    .for('update');
  for (const bucket of open) {
    const added = await appendLedgerEntry(tx, {
      orgId,
      delta: -bucket.remainingMc,
      reason: 'expire',
      idempotencyKey: `${key}:${bucket.id}`,
      refType: 'credit_bucket',
      refId: bucket.id,
    });
    if (added) await tx.update(b).set({ remainingMc: 0 }).where(eq(b.id, bucket.id));
  }
}

/** Litige gagné : rend les crédits retirés pour ce paiement. */
async function restoreBuckets(tx: Transaction, orgId: string, paymentRef: string): Promise<void> {
  const l = schema.creditLedger;
  const b = schema.creditBuckets;
  const taken = await tx
    .select({ bucketId: l.refId, delta: l.delta })
    .from(l)
    .where(sql`starts_with(${l.idempotencyKey}, ${`reverse:${paymentRef}:`})`);
  for (const t of taken) {
    if (!t.bucketId) continue;
    const added = await appendLedgerEntry(tx, {
      orgId,
      delta: -t.delta,
      reason: 'adjustment',
      idempotencyKey: `restore:${paymentRef}:${t.bucketId}`,
      refType: 'credit_bucket',
      refId: t.bucketId,
    });
    if (added)
      await tx
        .update(b)
        .set({ remainingMc: sql`least(${b.grantedMc}, ${b.remainingMc} + ${-t.delta})` })
        .where(eq(b.id, t.bucketId));
  }
}

/**
 * Remboursement intégral ou litige : les crédits du paiement sont retirés et l'abonnement passe
 * en attente (litige gagné : tout est rendu ; litige perdu : abonnement résilié).
 */
async function applyReversal(
  tx: Transaction,
  e: Extract<BillingEvent, { type: 'payment.reversed' }>,
): Promise<'applied' | 'stale'> {
  const b = schema.creditBuckets;
  const s = schema.subscriptions;
  const [sub] = await tx.select().from(s).for('update');
  const subscription = e.target === 'subscription' && sub?.provider !== 'manual' ? sub : undefined;
  if (e.target === 'subscription' && !subscription) return 'stale';
  // Remboursement d'un ancien mois : la période en cours, payée, n'est pas touchée.
  if (
    e.state === 'refunded' &&
    subscription &&
    e.paidAt &&
    new Date(e.paidAt).getTime() < subscription.periodStart.getTime() - 3 * 86_400_000
  )
    return 'stale';
  if (e.state === 'dispute_won') {
    await restoreBuckets(tx, e.organizationId, e.paymentRef);
    if (subscription?.status === 'on_hold')
      await tx.update(s).set({ status: 'active', updatedAt: sql`now()` });
    return 'applied';
  }
  if (e.state === 'dispute_opened') {
    // Événements dans le désordre : un litige déjà clos ne retire plus rien.
    const [closed] = await tx
      .select({ id: schema.billingEvents.id })
      .from(schema.billingEvents)
      .where(
        inArray(schema.billingEvents.eventId, [
          `rev:dispute_won:${e.paymentRef}`,
          `rev:dispute_lost:${e.paymentRef}`,
        ]),
      );
    if (closed) return 'stale';
  }
  await revokeBuckets(
    tx,
    e.organizationId,
    e.target === 'pack'
      ? eq(b.ref, `pack:${e.paymentRef}`)
      : inArray(b.origin, ['plan', 'rollover']),
    `reverse:${e.paymentRef}`,
  );
  if (subscription && subscription.status !== 'canceled')
    await tx.update(s).set({
      status: e.state === 'dispute_lost' ? 'canceled' : 'on_hold',
      updatedAt: sql`now()`,
    });
  return 'applied';
}
