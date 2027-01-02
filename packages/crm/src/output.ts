/**
 * Sortie des prospects vers l'EXTÉRIEUR (export, API publique, webhooks, MCP, n8n). Un champ ne
 * sort que s'il porte une preuve d'une source qui autorise ce canal ; une coordonnée exige en plus
 * le garde-fou juridique ; une fiche sans nom redistribuable est omise (comptée `restricted`).
 */
import { allowedChannelsOf, canDisclose } from '@scoutra/agents';
import { canOutput, rightsFor, type OutputChannel } from '@scoutra/connectors';
import { verificationLevel, type VerificationLevel } from '@scoutra/core';
import { decryptSecret, type EncryptedSecret, type Keyring } from '@scoutra/crypto';
import { inArray, schema, type Transaction } from '@scoutra/db';

type ProspectRow = typeof schema.prospects.$inferSelect;

const ENRICHMENT_SOURCES = ['hunter', 'apollo', 'dropcontact'];

export interface OutputEvidence {
  fieldPath: string;
  sourceCode: string;
  contactId: string | null;
  sourceUrl?: string | null;
  collectedAt?: Date | null;
  sourceLicense?: string | null;
}

/** D'où vient un champ : source, URL, date de collecte, licence. */
export interface FieldProvenance {
  field: string;
  source: string;
  url: string | null;
  collectedAt: string | null;
  license: string | null;
}

export interface OutputContact {
  channel: 'email' | 'phone';
  value: string;
  verificationStatus: string;
  verification: VerificationLevel;
  /** Date de la dernière vérification (null : jamais). */
  verifiedAt: string | null;
  source: string;
}

export interface OutputProspect {
  id: string;
  campaignId: string | null;
  kind: string;
  name: string;
  countryCode: string;
  city: string | null;
  website: string | null;
  category: string | null;
  score: number | null;
  stage: string;
  qualification: string;
  ownerUserId: string | null;
  contacts: OutputContact[];
  signals: string[];
  sources: string[];
  attributions: string[];
  provenance: FieldProvenance[];
  deliveredAt: string | null;
  createdAt: string;
}

export interface ContactInput {
  id: string;
  channel: string;
  status: string;
  verifiedAt?: Date | null;
  /** Déchiffrement paresseux : appelé seulement si la coordonnée peut sortir. */
  value: () => string | null;
}

/** Projection pure d'un prospect selon les droits du canal ; null si rien n'est redistribuable. */
export function projectProspect(
  p: ProspectRow,
  evidence: readonly OutputEvidence[],
  contacts: readonly ContactInput[],
  channel: OutputChannel,
): OutputProspect | null {
  if (p.status === 'suppressed') return null;
  const allowed = evidence.filter((e) => canOutput(e.sourceCode, channel));
  const has = (field: string) => allowed.some((e) => e.fieldPath === field);
  if (!has('display_name')) return null;
  const attrs = (p.attributes ?? {}) as Record<string, unknown>;
  // Attributs sans provenance par champ : seulement si TOUTES les sources autorisent le canal.
  // La coordonnée ajoutée par un enrichissement du client n'est la source d'aucun attribut.
  const allAllowed = evidence
    .filter((e) => !(e.fieldPath === 'contact' && ENRICHMENT_SOURCES.includes(e.sourceCode)))
    .every((e) => canOutput(e.sourceCode, channel));
  const channels = allowedChannelsOf(p.channelDecisions);
  const out: OutputContact[] = [];
  const shown = new Set<string>();
  for (const c of contacts) {
    if (c.channel !== 'email' && c.channel !== 'phone') continue;
    if (c.status === 'invalid' || c.status === 'disposable') continue;
    const source = allowed.find((e) => e.contactId === c.id)?.sourceCode;
    if (!source) continue;
    if (!canDisclose({ channel: c.channel, delivered: !!p.deliveredAt, allowedChannels: channels }))
      continue;
    const value = c.value();
    if (value) shown.add(c.id);
    if (value)
      out.push({
        channel: c.channel,
        value,
        verificationStatus: c.status,
        verification: verificationLevel(c.status),
        verifiedAt: c.verifiedAt?.toISOString() ?? null,
        source,
      });
  }
  const sources = [...new Set(allowed.map((e) => e.sourceCode))].sort();
  return {
    id: p.id,
    campaignId: p.campaignId,
    kind: p.kind,
    name: p.displayName,
    countryCode: p.countryCode,
    city: allAllowed ? p.city : null,
    website: has('website_domain') ? p.websiteDomain : null,
    category: allAllowed && typeof attrs.category === 'string' ? attrs.category : null,
    score: p.score,
    stage: p.stageKey,
    qualification: p.qualification,
    ownerUserId: p.ownerUserId,
    contacts: out,
    signals: [
      ...new Set(
        allowed
          .filter((e) => e.fieldPath.startsWith('signals.'))
          .map((e) => e.fieldPath.slice('signals.'.length)),
      ),
    ],
    sources,
    attributions: [
      ...new Set(sources.map((s) => rightsFor(s).attribution).filter((a): a is string => !!a)),
    ],
    // Champs visibles seulement, et seulement les sources qui autorisent ce canal.
    provenance: allowed
      .filter((e) => !e.contactId || shown.has(e.contactId))
      .map((e) => ({
        field: e.fieldPath,
        source: e.sourceCode,
        url: e.sourceUrl ?? null,
        collectedAt: e.collectedAt?.toISOString() ?? null,
        license: e.sourceLicense ?? null,
      })),
    deliveredAt: p.deliveredAt?.toISOString() ?? null,
    createdAt: p.createdAt.toISOString(),
  };
}

function groupByProspect<T extends { prospectId: string | null }>(list: T[]) {
  const map = new Map<string, T[]>();
  for (const x of list) {
    if (!x.prospectId) continue;
    const l = map.get(x.prospectId);
    if (l) l.push(x);
    else map.set(x.prospectId, [x]);
  }
  return map;
}

/** Charge preuves et coordonnées (sous RLS) puis applique `projectProspect`. */
export async function outputProspects(
  tx: Transaction,
  rows: readonly ProspectRow[],
  o: { orgId: string; channel: OutputChannel; keyring: Keyring; includeContacts?: boolean },
): Promise<{ items: OutputProspect[]; restricted: number }> {
  if (rows.length === 0) return { items: [], restricted: 0 };
  const ids = rows.map((r) => r.id);
  const e = schema.evidence;
  const evidence = await tx
    .select({
      prospectId: e.prospectId,
      contactId: e.contactId,
      fieldPath: e.fieldPath,
      sourceCode: e.sourceCode,
      sourceUrl: e.sourceUrl,
      collectedAt: e.collectedAt,
      sourceLicense: e.sourceLicense,
    })
    .from(e)
    .where(inArray(e.prospectId, ids));
  const contacts =
    o.includeContacts === false
      ? []
      : await tx.select().from(schema.contacts).where(inArray(schema.contacts.prospectId, ids));
  const ev = groupByProspect(evidence);
  const ct = groupByProspect(contacts);
  const items: OutputProspect[] = [];
  let restricted = 0;
  for (const p of rows) {
    const projected = projectProspect(
      p,
      ev.get(p.id) ?? [],
      (ct.get(p.id) ?? []).map((c) => ({
        id: c.id,
        channel: c.channel,
        status: c.verificationStatus,
        verifiedAt: c.verifiedAt,
        value: () => {
          try {
            return decryptSecret(
              c.valueEncrypted as EncryptedSecret,
              { orgId: o.orgId, purpose: `contact:${c.channel}` },
              o.keyring,
            );
          } catch {
            return null;
          }
        },
      })),
      o.channel,
    );
    if (projected) items.push(projected);
    else restricted++;
  }
  return { items, restricted };
}
