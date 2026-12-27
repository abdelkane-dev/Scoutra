/**
 * Copies d'une coordonnée ou d'un nom ailleurs que dans la fiche (cellules d'enrichissement,
 * traitements en masse, réponses d'API rejouables). Appelé par TOUTE opposition et tout
 * effacement, dans la même transaction : les réponses rejouables sont supprimées tout de suite,
 * le reste (chiffré) est relu et nettoyé par le worker (consommateur `purge`).
 */
import { schema, type Transaction } from '@scoutra/db';
import { emitEvent } from './outbox';

export async function requestPurge(tx: Transaction, orgId: string): Promise<void> {
  await tx.delete(schema.apiIdempotency);
  await emitEvent(tx, orgId, 'data.purge_requested', {}, { consumers: ['purge'] });
}
