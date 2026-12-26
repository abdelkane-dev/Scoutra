/**
 * Purge des contenus déjà enregistrés depuis des sources NON STOCKABLES (Google Places, Brave).
 * La fiche garde l'identifiant de lieu (`place_id`) et tout ce qu'une autre source prouve.
 * Idempotente : une fiche purgée porte `attributes.rightsPurged`.
 */
import { NON_STORABLE_SOURCES } from '@scoutra/connectors';
import {
  and,
  eq,
  inArray,
  isNull,
  rightsPurgeOrgs,
  schema,
  sql,
  withTenant,
  writeAudit,
  type Database,
  type Transaction,
} from '@scoutra/db';

type ProspectRow = typeof schema.prospects.$inferSelect;

export const PURGED_TEXT = 'Contenu retiré (droits de la source)';

/** Nom de remplacement : aucun contenu de la source, seulement la fin de l'identifiant. */
export function placeholderName(externalId: string | null, id: string): string {
  if (externalId?.startsWith('gplace:')) return `Lieu Google · ${externalId.slice(-6)}`;
  return `Fiche retirée · ${id.slice(0, 6)}`;
}

async function scrubProspect(tx: Transaction, p: ProspectRow) {
  const evidence = await tx
    .select()
    .from(schema.evidence)
    .where(eq(schema.evidence.prospectId, p.id));
  const blocked = (code: string) => NON_STORABLE_SOURCES.includes(code);
  // Le site lu sur un domaine issu d'une source non stockable dépend de cette source.
  const independent = evidence.some((e) => !blocked(e.sourceCode) && e.sourceCode !== 'website');
  const keep = independent ? evidence.filter((e) => !blocked(e.sourceCode)) : [];
  const attrs = (p.attributes ?? {}) as Record<string, unknown>;
  const externalId = typeof attrs.externalId === 'string' ? attrs.externalId : null;
  const placeRef = externalId?.startsWith('gplace:') ? externalId : null;
  const hasName = keep.some((e) => e.fieldPath === 'display_name');
  const name = hasName ? p.displayName : placeholderName(externalId, p.id);

  const keptContacts = new Set(keep.map((e) => e.contactId));
  const contacts = await tx
    .select({ id: schema.contacts.id })
    .from(schema.contacts)
    .where(eq(schema.contacts.prospectId, p.id));
  const drop = contacts.map((c) => c.id).filter((id) => !keptContacts.has(id));
  if (drop.length) await tx.delete(schema.contacts).where(inArray(schema.contacts.id, drop));
  const dropEvidence = evidence.filter((e) => !keep.includes(e)).map((e) => e.id);
  if (dropEvidence.length)
    await tx.delete(schema.evidence).where(inArray(schema.evidence.id, dropEvidence));

  // Attributs dont la provenance n'est pas connue champ par champ : retirés.
  const unknownProvenance = [
    'address',
    'category',
    'rating',
    'ratingCount',
    'snippet',
    'sourceUrl',
    'signals',
    'siteFacts',
    'siteTitle',
    'siteDescription',
  ];
  const others = Object.fromEntries(
    Object.entries(attrs).filter(([k]) => !unknownProvenance.includes(k)),
  );
  const marker = { ...(placeRef ? { placeRef } : {}), rightsPurged: true };
  await tx
    .update(schema.prospects)
    .set({
      displayName: name,
      websiteDomain: keep.some((e) => e.fieldPath === 'website_domain') ? p.websiteDomain : null,
      attributes: keep.length
        ? { ...others, ...marker }
        : { ...(externalId ? { externalId } : {}), ...marker },
      ...(keep.length
        ? {}
        : {
            scoreReasons: [],
            channelDecisions: [],
            dedupeKey: externalId ? `ext:${externalId}` : `purged:${p.id}`,
          }),
      updatedAt: sql`now()`,
    })
    .where(eq(schema.prospects.id, p.id));

  if (hasName) return;
  // Le nom repris dans les messages, tâches et notifications est retiré aussi.
  await tx
    .delete(schema.messages)
    .where(and(eq(schema.messages.prospectId, p.id), isNull(schema.messages.sentAt)));
  await tx
    .update(schema.messages)
    .set({ subject: PURGED_TEXT, body: PURGED_TEXT })
    .where(eq(schema.messages.prospectId, p.id));
  await tx
    .update(schema.tasks)
    .set({ title: sql`left(replace(${schema.tasks.title}, ${p.displayName}, ${name}), 200)` })
    .where(eq(schema.tasks.prospectId, p.id));
  if (p.displayName.length >= 3)
    await tx.update(schema.notifications).set({
      title: sql`replace(${schema.notifications.title}, ${p.displayName}, ${name})`,
      body: sql`replace(${schema.notifications.body}, ${p.displayName}, ${name})`,
    });
}

/** Purge d'une organisation (transaction `withTenant`) ; retourne le nombre de fiches traitées. */
export async function purgeForbiddenSourceData(
  tx: Transaction,
  orgId: string,
  limit = 500,
): Promise<number> {
  const rows = await tx
    .select()
    .from(schema.prospects)
    .where(
      and(
        sql`${schema.prospects.sourceCodes} && ${sql.param([...NON_STORABLE_SOURCES])}::text[]`,
        sql`not (${schema.prospects.attributes} ? 'rightsPurged')`,
      ),
    )
    .limit(limit);
  for (const p of rows) await scrubProspect(tx, p);
  if (rows.length)
    await writeAudit(tx, {
      orgId,
      actorType: 'system',
      action: 'compliance.source_rights_purged',
      metadata: { prospects: rows.length },
    });
  return rows.length;
}

/** Toutes les organisations concernées (worker). */
export async function runRightsPurge(db: Database): Promise<number> {
  let total = 0;
  for (const orgId of await rightsPurgeOrgs(db, [...NON_STORABLE_SOURCES])) {
    for (;;) {
      const n = await withTenant(db, { orgId }, (tx) => purgeForbiddenSourceData(tx, orgId));
      total += n;
      if (n < 500) break;
    }
  }
  return total;
}
