/** Débit des consommations hors campagne (API, tables) : même grand livre, mêmes règles. */
import { MILLICREDITS_PER_CREDIT } from '@scoutra/billing';
import { AppError } from '@scoutra/core';
import {
  and,
  count,
  eq,
  schema,
  spendCredits,
  sql,
  walletBalanceMc,
  withTenant,
  type Database,
  type Transaction,
} from '@scoutra/db';
import { emitEvent } from '@scoutra/crm';
import { ensureTrialCredits } from '@scoutra/queue';

export type Mode = 'saas' | 'license';

/** Coûts en millicrédits (barème, concept v2 §6). */
export const COSTS_MC = {
  indexRecord: 100,
  enrichedCompany: 1 * MILLICREDITS_PER_CREDIT,
  /** Colonne IA : par cellule réussie. */
  aiCell: 200,
} as const;

/** Refus immédiat (402) avant un travail coûteux si le solde ne couvre pas `amountMc`. */
export async function assertBalance(
  db: Database,
  mode: Mode,
  orgId: string,
  amountMc: number,
): Promise<void> {
  if (mode === 'license') return;
  const balance = await withTenant(db, { orgId }, async (tx) => {
    await ensureTrialCredits(tx, orgId);
    return walletBalanceMc(tx, orgId);
  });
  if (balance < amountMc) throw new AppError('insufficient_credits');
}

/** Débit idempotent ; « pas de résultat = pas de débit » (montant nul ignoré). Licence : rien. */
export async function charge(
  tx: Transaction,
  mode: Mode,
  o: { orgId: string; amountMc: number; key: string; refType: string; refId?: string },
): Promise<number> {
  if (mode === 'license' || o.amountMc <= 0) return 0;
  await ensureTrialCredits(tx, o.orgId);
  const r = await spendCredits(tx, o);
  if (r === 'spent' && (await walletBalanceMc(tx, o.orgId)) < 50 * MILLICREDITS_PER_CREDIT) {
    const day = new Date().toISOString().slice(0, 10);
    const d = schema.webhookDeliveries;
    const [warned] = await tx
      .select({ n: count() })
      .from(d)
      .where(and(eq(d.event, 'credits.low'), sql`${d.ref}->>'day' = ${day}`));
    if (!warned?.n) await emitEvent(tx, o.orgId, 'credits.low', { day });
  }
  return r === 'spent' ? o.amountMc : 0;
}
