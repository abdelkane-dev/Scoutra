/**
 * « Rebond = crédit rendu ». Un email rebondi ou un faux numéro, signalé à la main ou par un
 * outil de campagne connecté, marque la coordonnée invalide, la retire des prochaines collectes
 * et rend les crédits réellement débités pour elle : dans un délai, une seule fois, et sous un
 * plafond glissant (anti-abus). Journal en ajout seul, sans valeur en clair.
 */
import { decryptSecret, type EncryptedSecret, type Keyring } from '@scoutra/crypto';
import {
  and,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  like,
  ne,
  schema,
  sql,
  grantCredits,
  writeAudit,
  type Transaction,
} from '@scoutra/db';
import { AppError } from '@scoutra/core';
import { z } from 'zod';
import { subjectHash } from './compliance';
import { phoneHashes } from './phone';

export const BOUNCE_POLICY = {
  /** Délai après la livraison (ou l'enrichissement) pour signaler. */
  windowDays: 30,
  /** Plafond rendu sur 30 jours glissants : max(plancher, part de la consommation). */
  capFloorMc: 20_000,
  capRatio: 0.15,
  /** Validité des crédits rendus. */
  refundValidityDays: 90,
} as const;

const DAY = 86_400_000;

export const bounceInputSchema = z.union([
  z.object({ contactId: z.uuid() }).strict(),
  z
    .object({
      channel: z.enum(['email', 'phone']),
      value: z.string().trim().min(3).max(320),
    })
    .strict(),
]);
export type BounceInput = z.infer<typeof bounceInputSchema>;

export type RefundStatus =
  | 'refunded'
  | 'partial'
  | 'capped'
  | 'outside_window'
  | 'not_charged'
  | 'already_refunded'
  | 'license';

export interface BounceContext {
  orgId: string;
  hashKey: Buffer;
  keyring: Keyring;
  mode: 'saas' | 'license';
  /** null : toute l'organisation ; sinon les seuls prospects de ce membre. */
  ownerOnly: string | null;
  userId?: string | null;
  source: string;
  now?: Date;
}

export interface BounceResult {
  prospectId: string;
  status: RefundStatus | 'duplicate';
  credits: number;
}

interface Charge {
  key: string;
  amountMc: number;
  at: Date;
}
interface Target {
  prospectId: string;
  channel: 'email' | 'phone';
  valueHash: string;
  contactIds: string[];
  charges: Charge[];
}

/** Plafond et montant déjà rendu sur les 30 derniers jours. */
export async function refundAllowance(tx: Transaction, now = new Date()) {
  const since = new Date(now.getTime() - 30 * DAY);
  const c = schema.creditConsumptions;
  const l = schema.creditLedger;
  const b = schema.creditBuckets;
  const [consumed] = await tx
    .select({ n: sql<string>`coalesce(sum(${c.amountMc}), 0)` })
    .from(c)
    .where(gte(c.createdAt, since));
  const [spent] = await tx
    .select({ n: sql<string>`coalesce(sum(-${l.delta}), 0)` })
    .from(l)
    .where(and(eq(l.reason, 'usage'), gte(l.createdAt, since)));
  const [used] = await tx
    .select({ n: sql<string>`coalesce(sum(${b.grantedMc}), 0)` })
    .from(b)
    .where(and(like(b.ref, 'bounce:%'), gte(b.createdAt, since)));
  const capMc = Math.max(
    BOUNCE_POLICY.capFloorMc,
    Math.floor((Number(consumed?.n ?? 0) + Number(spent?.n ?? 0)) * BOUNCE_POLICY.capRatio),
  );
  return { capMc, usedMc: Number(used?.n ?? 0) };
}

async function refund(
  tx: Transaction,
  ctx: BounceContext,
  charges: Charge[],
  now: Date,
): Promise<{ status: RefundStatus; amountMc: number }> {
  if (ctx.mode === 'license') return { status: 'license', amountMc: 0 };
  if (!charges.length) return { status: 'not_charged', amountMc: 0 };
  const eligible = charges.filter(
    (x) => now.getTime() - x.at.getTime() <= BOUNCE_POLICY.windowDays * DAY,
  );
  if (!eligible.length) return { status: 'outside_window', amountMc: 0 };
  const { capMc, usedMc } = await refundAllowance(tx, now);
  let left = capMc - usedMc;
  let given = 0;
  let wanted = 0;
  for (const x of eligible) {
    const amount = Math.min(x.amountMc, left);
    if (amount <= 0) {
      wanted += x.amountMc;
      continue;
    }
    // Référence unique par débit : jamais rendu deux fois, même par un autre signalement.
    const granted = await grantCredits(tx, {
      orgId: ctx.orgId,
      origin: 'adjustment',
      amountMc: amount,
      expiresAt: new Date(now.getTime() + BOUNCE_POLICY.refundValidityDays * DAY),
      ref: `bounce:${x.key}`.slice(0, 200),
    });
    if (!granted) continue;
    wanted += x.amountMc;
    given += amount;
    left -= amount;
  }
  if (!wanted) return { status: 'already_refunded', amountMc: 0 };
  if (!given) return { status: 'capped', amountMc: 0 };
  return { status: given < wanted ? 'partial' : 'refunded', amountMc: given };
}

/** Prospects livrés portant cette valeur (coordonnée de la fiche ou cellule de table débitée). */
async function targets(tx: Transaction, ctx: BounceContext, input: BounceInput): Promise<Target[]> {
  const p = schema.prospects;
  const c = schema.contacts;
  const visible = and(
    isNotNull(p.deliveredAt),
    ne(p.status, 'suppressed'),
    ctx.ownerOnly ? eq(p.ownerUserId, ctx.ownerOnly) : undefined,
  );
  const [org] = await tx
    .select({ country: schema.organizations.countryCode })
    .from(schema.organizations);
  let channel: 'email' | 'phone';
  let hashes: string[];
  let primary: string;
  if ('contactId' in input) {
    const [row] = await tx
      .select({ channel: c.channel, hash: c.valueHash })
      .from(c)
      .innerJoin(p, eq(p.id, c.prospectId))
      .where(and(eq(c.id, input.contactId), visible));
    if (!row || (row.channel !== 'email' && row.channel !== 'phone'))
      throw new AppError('not_found');
    channel = row.channel;
    primary = row.hash;
    hashes = [row.hash];
  } else {
    channel = input.channel;
    primary = subjectHash(channel, input.value, ctx.hashKey, org?.country).hash;
    hashes = channel === 'phone' ? phoneHashes(input.value, ctx.hashKey, org?.country) : [primary];
  }
  const found = new Map<string, Target>();
  const target = (prospectId: string) => {
    let t = found.get(prospectId);
    if (!t)
      found.set(
        prospectId,
        (t = { prospectId, channel, valueHash: primary, contactIds: [], charges: [] }),
      );
    return t;
  };
  const contacts = await tx
    .select({ id: c.id, prospectId: c.prospectId, hash: c.valueHash, at: p.deliveredAt })
    .from(c)
    .innerJoin(p, eq(p.id, c.prospectId))
    .where(and(eq(c.channel, channel), inArray(c.valueHash, hashes), visible))
    .limit(20);
  for (const row of contacts) {
    const t = target(row.prospectId);
    t.contactIds.push(row.id);
    t.valueHash = row.hash;
  }
  // Cellules de table débitées portant la même valeur (chiffrées : comparées après lecture).
  const cell = schema.tableCells;
  const tr = schema.tableRows;
  const cells = await tx
    .select({
      id: cell.id,
      value: cell.value,
      costMc: cell.costMc,
      at: cell.updatedAt,
      prospectId: tr.prospectId,
    })
    .from(cell)
    .innerJoin(tr, eq(tr.id, cell.rowId))
    .innerJoin(p, eq(p.id, tr.prospectId))
    .where(and(isNotNull(cell.value), sql`${cell.costMc} > 0`, visible))
    .orderBy(desc(cell.updatedAt))
    .limit(2000);
  for (const row of cells) {
    let value: string;
    try {
      value = decryptSecret(
        row.value as EncryptedSecret,
        { orgId: ctx.orgId, purpose: 'table_cell' },
        ctx.keyring,
      );
    } catch {
      continue;
    }
    let same: boolean;
    try {
      same = hashes.includes(subjectHash(channel, value, ctx.hashKey, org?.country).hash);
    } catch {
      continue; // cellule d'un autre type (site web)
    }
    if (same)
      target(row.prospectId).charges.push({
        key: `cell:${row.id}`,
        amountMc: row.costMc,
        at: row.at,
      });
  }
  // Débit de livraison des prospects dont la coordonnée de fiche est en cause.
  const ids = [...found.values()].filter((t) => t.contactIds.length).map((t) => t.prospectId);
  if (ids.length) {
    const k = schema.creditConsumptions;
    const paid = await tx.select().from(k).where(inArray(k.prospectId, ids));
    const delivered = new Map(contacts.map((x) => [x.prospectId, x.at!]));
    for (const row of paid)
      target(row.prospectId!).charges.push({
        key: row.idempotencyKey,
        amountMc: row.amountMc,
        at: delivered.get(row.prospectId!) ?? row.createdAt,
      });
  }
  return [...found.values()];
}

/** Enregistre le rebond et rend les crédits éligibles. Liste vide : valeur jamais livrée. */
export async function reportBounce(
  tx: Transaction,
  ctx: BounceContext,
  input: BounceInput,
): Promise<BounceResult[]> {
  const now = ctx.now ?? new Date();
  // Un signalement à la fois par organisation : le plafond ne peut pas être contourné.
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`bounce:${ctx.orgId}`}, 0))`,
  );
  const out: BounceResult[] = [];
  const b = schema.bounces;
  for (const t of await targets(tx, ctx, input)) {
    const [seen] = await tx
      .select({ id: b.id })
      .from(b)
      .where(
        and(eq(b.prospectId, t.prospectId), eq(b.channel, t.channel), eq(b.valueHash, t.valueHash)),
      );
    if (seen) {
      out.push({ prospectId: t.prospectId, status: 'duplicate', credits: 0 });
      continue;
    }
    const r = await refund(tx, ctx, t.charges, now);
    await tx.insert(b).values({
      organizationId: ctx.orgId,
      prospectId: t.prospectId,
      channel: t.channel,
      valueHash: t.valueHash,
      kind: t.channel === 'email' ? 'bounce' : 'wrong_number',
      source: ctx.source.slice(0, 40),
      reportedBy: ctx.userId ?? null,
      refundedMc: r.amountMc,
      refundStatus: r.status,
      createdAt: now,
    });
    if (t.contactIds.length)
      await tx
        .update(schema.contacts)
        .set({ verificationStatus: 'invalid', verifiedAt: now })
        .where(inArray(schema.contacts.id, t.contactIds));
    // Jamais recollectée : la valeur rejoint la liste d'opposition (empreinte seulement).
    await tx
      .insert(schema.suppressionList)
      .values({
        organizationId: ctx.orgId,
        valueHash: t.valueHash,
        channel: t.channel,
        reason: 'bounce',
        valueKind: t.channel,
        displayHint: '•••',
        createdBy: ctx.userId ?? null,
      })
      .onConflictDoNothing();
    await writeAudit(tx, {
      orgId: ctx.orgId,
      actorType: ctx.userId ? 'user' : 'system',
      actorUserId: ctx.userId ?? undefined,
      action: 'quality.bounce_reported',
      targetType: 'prospect',
      targetId: t.prospectId,
      metadata: { channel: t.channel, source: ctx.source, refund: r.status, mc: r.amountMc },
    });
    out.push({ prospectId: t.prospectId, status: r.status, credits: r.amountMc / 1000 });
  }
  return out;
}

/** Journal des signalements (sans aucune coordonnée). */
export async function listBounces(tx: Transaction, ownerOnly: string | null, limit = 100) {
  const b = schema.bounces;
  const p = schema.prospects;
  const rows = await tx
    .select({
      id: b.id,
      prospectId: b.prospectId,
      name: p.displayName,
      channel: b.channel,
      kind: b.kind,
      source: b.source,
      refundedMc: b.refundedMc,
      status: b.refundStatus,
      at: b.createdAt,
    })
    .from(b)
    .innerJoin(p, eq(p.id, b.prospectId))
    .where(ownerOnly ? eq(p.ownerUserId, ownerOnly) : undefined)
    .orderBy(desc(b.createdAt))
    .limit(limit);
  return rows.map(({ refundedMc, ...r }) => ({ ...r, credits: refundedMc / 1000 }));
}
