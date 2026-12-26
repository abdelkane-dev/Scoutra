import { AppError } from '@scoutra/core';
import { eq, isNull, lockOrgQuotas, schema, sql, type Transaction } from '@scoutra/db';

/**
 * Plafonds de nombre d'objets créés par les utilisateurs (constat 10 de la revue CRM) : évite
 * qu'un compte fasse grossir la base ou rende une liste coûteuse à servir.
 */
export const OBJECT_LIMITS = {
  savedViews: 50,
  savedSearches: 50,
  lists: 200,
  sequences: 100,
  automations: 50,
  apiKeys: 20,
} as const;
export type LimitedObject = keyof typeof OBJECT_LIMITS;

/** À appeler dans la transaction de création (sérialisée par organisation). */
export async function assertUnderLimit(
  tx: Transaction,
  orgId: string,
  kind: LimitedObject,
  userId: string,
): Promise<void> {
  await lockOrgQuotas(tx, orgId);
  const s = schema;
  const [table, where] = {
    savedViews: [s.savedViews, eq(s.savedViews.userId, userId)],
    savedSearches: [s.savedSearches, eq(s.savedSearches.userId, userId)],
    lists: [s.prospectLists, undefined],
    sequences: [s.sequences, undefined],
    automations: [s.automations, undefined],
    apiKeys: [s.apiCredentials, isNull(s.apiCredentials.revokedAt)],
  }[kind] as [typeof s.savedViews, ReturnType<typeof eq> | undefined];
  const [r] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(table)
    .where(where);
  if ((r?.n ?? 0) >= OBJECT_LIMITS[kind]) throw new AppError('quota_exceeded', `plafond ${kind}`);
}
