/**
 * Retrait de coordonnées pour opposition ou effacement : UN seul chemin. Il purge les preuves de
 * consentement et demande à chaque outil connecté qui a reçu la fiche de retirer la personne.
 */
import { and, inArray, or, schema, sql, type Transaction } from '@scoutra/db';
import { emitEvent } from './outbox';

export type RemovalReason = 'opposition' | 'erasure';

export async function removeContacts(
  tx: Transaction,
  orgId: string,
  o: {
    reason: RemovalReason;
    /** Coordonnées visées. */
    where?: Parameters<typeof or>[0];
    /** Fiches opposées ou effacées en entier (toutes leurs coordonnées). */
    prospectIds?: string[];
  },
): Promise<{ id: string; prospectId: string }[]> {
  const c = schema.contacts;
  const whole = o.prospectIds?.length ? inArray(c.prospectId, o.prospectIds) : undefined;
  if (!o.where && !whole) return [];
  const rows = await tx.select().from(c).where(or(o.where, whole));
  const ids = [...new Set([...(o.prospectIds ?? []), ...rows.map((r) => r.prospectId)])];
  if (!ids.length) return [];

  // Valeurs d'enrichissement copiées dans les tables (cellules de ces fiches) : retirées.
  const cells = schema.tableCells;
  const tr = schema.tableRows;
  await tx
    .delete(cells)
    .where(
      inArray(cells.rowId, tx.select({ id: tr.id }).from(tr).where(inArray(tr.prospectId, ids))),
    );

  const optins = schema.messagingOptins;
  const phones = rows.filter((r) => r.channel === 'phone').map((r) => r.valueHash);
  const scope = or(
    o.prospectIds?.length ? inArray(optins.prospectId, o.prospectIds) : undefined,
    phones.length
      ? and(inArray(optins.prospectId, ids), inArray(optins.valueHash, phones))
      : undefined,
  );
  if (scope)
    await tx
      .update(optins)
      .set({ proof: '[effacé]', revokedAt: sql`coalesce(${optins.revokedAt}, now())` })
      .where(scope);

  const l = schema.recordLinks;
  const links = await tx.select().from(l).where(inArray(l.prospectId, ids));
  for (const link of links) {
    const mine = rows.filter((r) => r.prospectId === link.prospectId);
    await emitEvent(
      tx,
      orgId,
      'contact.opposed',
      {
        prospectId: link.prospectId,
        reason: o.reason,
        // Une adresse email sert d'identifiant chez certains outils : jamais en clair ici.
        ...(link.externalId.includes('@') ? {} : { externalId: link.externalId }),
      },
      {
        consumers: [`connector:${link.connectionId}`],
        // Enveloppes chiffrées des coordonnées, effacées dès le retrait confirmé.
        secret: mine.map((r) => ({ channel: r.channel, value: r.valueEncrypted })),
      },
    );
  }
  if (rows.length)
    await tx.delete(c).where(
      inArray(
        c.id,
        rows.map((r) => r.id),
      ),
    );
  return rows.map((r) => ({ id: r.id, prospectId: r.prospectId }));
}
