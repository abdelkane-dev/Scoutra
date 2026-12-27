/**
 * Copies d'une coordonnée ou d'un nom ailleurs que dans la fiche (cellules d'enrichissement,
 * traitements en masse, réponses d'API rejouables). Appelé par TOUTE opposition et tout
 * effacement, dans la même transaction : les réponses rejouables sont supprimées tout de suite,
 * le reste (chiffré) est relu et nettoyé par le worker (consommateur `purge`).
 */
import { and, eq, lte, schema, sql, type Transaction } from '@scoutra/db';
import { emitEvent } from './outbox';

export async function requestPurge(tx: Transaction, orgId: string): Promise<void> {
  await tx.delete(schema.apiIdempotency);
  // Une passe complète encore en attente couvrira aussi cette demande (verrou : elle ne peut
  // pas démarrer avant la fin de cette transaction).
  const d = schema.eventDeliveries;
  const e = schema.domainEvents;
  const [waiting] = await tx
    .select({ id: d.id })
    .from(d)
    .innerJoin(e, eq(e.id, d.eventId))
    .where(
      and(
        eq(d.consumer, 'purge'),
        eq(d.state, 'pending'),
        lte(d.nextAttemptAt, sql`now()`),
        sql`${e.data} = '{}'::jsonb`,
      ),
    )
    .limit(1)
    .for('update', { of: d });
  if (!waiting) await emitEvent(tx, orgId, 'data.purge_requested', {}, { consumers: ['purge'] });
}
