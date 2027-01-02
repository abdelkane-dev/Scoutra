/**
 * Services de l'index, communs à l'interface, à l'API publique et au MCP : mêmes filtres, mêmes
 * oppositions, même garde-fou juridique. L'aperçu (gratuit) masque les coordonnées ; la fiche
 * complète (payante par l'API) ne montre que les canaux autorisés pour le pays.
 */
import { allowedChannels } from '@scoutra/compliance';
import { indexCategoriesFor, indexMinConfidence, rightsFor } from '@scoutra/connectors';
import { AppError, ConcurrencySlots, isoCountrySchema, normalizeSearch } from '@scoutra/core';
import { keyedHash, normalizeContactValue } from '@scoutra/crypto';
import { isDomainSuppressed, phoneHashes } from '@scoutra/crm';
import {
  countPlaces,
  inArray,
  indexCoverage,
  schema,
  searchPlaces,
  type Database,
  type PlaceCursor,
  type PlaceFilters,
  type PlaceRow,
  type Transaction,
} from '@scoutra/db';
import { z } from 'zod';

const list = <S extends z.ZodType<string, string>>(item: S, max: number) =>
  z
    .preprocess(
      (v) => (typeof v === 'string' ? v.split(',').filter(Boolean) : v),
      z.array(item).max(max),
    )
    .optional();
const flag = z
  .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
  .optional();

/** Critères de recherche dans l'index (paramètres d'URL, corps JSON ou outil MCP). */
export const indexQuerySchema = z
  .object({
    /** Obligatoire : aucune requête ne parcourt l'index mondial entier (revue M5). */
    country: isoCountrySchema,
    q: z
      .string()
      .trim()
      .max(100)
      .refine((v) => normalizeSearch(v).length >= 3, '3 caractères au moins')
      .optional(),
    category: list(z.string().regex(/^[a-z0-9_]{2,80}$/), 10),
    city: z.string().trim().min(2).max(100).optional(),
    has: list(z.enum(['email', 'phone', 'website']), 3),
    noWebsite: flag,
    minConfidence: z.coerce.number().min(0).max(1).optional(),
  })
  .strict();
export type IndexQuery = z.infer<typeof indexQuerySchema>;

export function toPlaceFilters(q: IndexQuery): PlaceFilters {
  // Un métier saisi (« restaurants ») devient des catégories ; sinon recherche par nom.
  const mapped = q.q && !q.category?.length ? indexCategoriesFor(q.q) : [];
  const categories = q.category?.length ? q.category : mapped;
  return {
    country: q.country,
    q: mapped.length ? undefined : q.q ? normalizeSearch(q.q) || undefined : undefined,
    categories: categories.length ? categories : undefined,
    city: q.city ? normalizeSearch(q.city) || undefined : undefined,
    has: q.has as PlaceFilters['has'],
    noWebsite: q.noWebsite,
    minConfidence: Math.round((q.minConfidence ?? indexMinConfidence()) * 1000),
  };
}

export const ATTRIBUTION = {
  source: 'Overture Maps Foundation',
  license: 'CDLA-Permissive-2.0 / Apache-2.0 / CC0-1.0',
  url: 'https://docs.overturemaps.org/attribution/',
};

export interface SuppressionView {
  domain(domain: string | null): boolean;
  contact(channel: 'email' | 'phone', value: string): boolean;
}

/** Oppositions de l'organisation appliquées aux résultats (sous RLS, empreintes seulement). */
export async function suppressionFor(
  tx: Transaction,
  hashKey: Buffer,
  places: readonly (Pick<PlaceRow, 'websiteDomain' | 'emails' | 'phones'> & {
    countryCode?: string | null;
  })[],
): Promise<SuppressionView> {
  const hashes = new Map<string, string>();
  // Un numéro se compare sous toutes ses écritures, lues avec le pays de la fiche.
  const phones = new Map<string, string[]>();
  const hashOf = (channel: 'email' | 'phone', value: string) => {
    const n = normalizeContactValue(channel, value);
    return n ? keyedHash(n, hashKey, `contact:${channel}`) : null;
  };
  for (const p of places) {
    for (const e of p.emails) {
      const h = hashOf('email', e);
      if (h) hashes.set(h, 'email');
    }
    for (const n of p.phones) {
      const forms = phoneHashes(n, hashKey, p.countryCode);
      phones.set(n, forms);
      for (const h of forms) hashes.set(h, 'phone');
    }
  }
  const blocked = new Set(
    hashes.size
      ? (
          await tx
            .select({ h: schema.suppressionList.valueHash })
            .from(schema.suppressionList)
            .where(inArray(schema.suppressionList.valueHash, [...hashes.keys()]))
        ).map((r) => r.h)
      : [],
  );
  const domains = new Set<string>();
  const candidates = [
    ...new Set(
      places.flatMap((p) => [p.websiteDomain, ...p.emails.map((e) => e.split('@')[1] ?? null)]),
    ),
  ].filter((d): d is string => !!d);
  for (const d of candidates) if (await isDomainSuppressed(tx, hashKey, [d])) domains.add(d);
  return {
    domain: (d) => !!d && domains.has(d),
    contact: (channel, value) => {
      if (channel === 'phone')
        return (phones.get(value) ?? phoneHashes(value, hashKey)).some((x) => blocked.has(x));
      const h = hashOf(channel, value);
      return (
        (h !== null && blocked.has(h)) ||
        (channel === 'email' && domains.has(value.split('@')[1] ?? ''))
      );
    },
  };
}

export function maskPhone(p: string): string {
  const d = p.replace(/[^\d+]/g, '');
  return d.length < 6 ? '••••' : `${d.slice(0, 4)} •• ••• ${d.slice(-2)}`;
}

/** Fiche d'aperçu : aucune coordonnée complète. */
export function previewItem(p: PlaceRow) {
  return {
    id: p.id,
    name: p.name,
    category: p.category,
    city: p.city,
    countryCode: p.countryCode,
    website: p.websiteDomain,
    phone: p.phones[0] ? maskPhone(p.phones[0]) : null,
    hasEmail: p.emails.length > 0,
    hasPhone: p.phones.length > 0,
    confidence: p.confidence / 1000,
    source: 'overture',
    license: p.licenses.join(', ') || null,
  };
}

/** Fiche complète : coordonnées des seuls canaux autorisés, hors oppositions. */
export function fullRecord(p: PlaceRow, senderCountry: string, sup: SuppressionView) {
  const allowed = new Set(
    allowedChannels({ recipientCountry: p.countryCode, senderCountry, audience: 'business' }, [
      'email',
      'phone',
    ]).map((c) => c.channel),
  );
  return {
    id: p.id,
    name: p.name,
    category: p.category,
    categories: p.categories,
    address: p.address,
    city: p.city,
    region: p.region,
    postcode: p.postcode,
    countryCode: p.countryCode,
    lat: p.lat,
    lon: p.lon,
    website: p.websiteDomain,
    emails: allowed.has('email') ? p.emails.filter((e) => !sup.contact('email', e)) : [],
    phones: allowed.has('phone') ? p.phones.filter((n) => !sup.contact('phone', n)) : [],
    socials: p.socials,
    confidence: p.confidence / 1000,
    licenses: p.licenses,
    attribution: rightsFor('scoutra_index').attribution,
    release: p.release,
  };
}

/** Au plus 3 requêtes d'index simultanées par organisation (pool partagé). */
const slots = new ConcurrencySlots();
export async function withIndexSlot<T>(orgId: string, fn: () => Promise<T>): Promise<T> {
  const release = slots.acquire({ [orgId]: 3 });
  if (!release) throw new AppError('rate_limited', 'requêtes d’index simultanées');
  try {
    return await fn();
  } finally {
    release();
  }
}

/** Aperçu instantané et gratuit (20 fiches au plus) avec le total. */
export async function previewIndex(
  db: Database,
  tx: Transaction,
  hashKey: Buffer,
  query: IndexQuery,
  limit = 20,
) {
  const filters = toPlaceFilters(query);
  const [rows, count] = await Promise.all([
    searchPlaces(db, filters, { limit: Math.min(limit, 20) }),
    countPlaces(db, filters),
  ]);
  const sup = await suppressionFor(tx, hashKey, rows);
  return {
    total: count.total,
    capped: count.capped,
    items: rows.filter((r) => !sup.domain(r.websiteDomain)).map(previewItem),
    attribution: [ATTRIBUTION],
  };
}

export async function countIndex(db: Database, query: IndexQuery) {
  return countPlaces(db, toPlaceFilters(query));
}

export async function coverage(db: Database) {
  return (await indexCoverage(db)).map((c) => ({
    country: c.countryCode,
    places: c.places,
    withEmail: c.withEmail,
    withPhone: c.withPhone,
    withWebsite: c.withWebsite,
    release: c.release,
    origin: c.origin,
    importedAt: c.importedAt,
  }));
}

export const encodeCursor = (v: unknown): string =>
  Buffer.from(JSON.stringify(v)).toString('base64url');

export function decodeCursor<S extends z.ZodType>(raw: string | undefined, s: S) {
  if (!raw) return undefined;
  try {
    const r = s.safeParse(JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')));
    if (r.success) return r.data as z.infer<S>;
  } catch {
    /* curseur illisible */
  }
  return null;
}

export const placeCursorSchema = z
  .object({ confidence: z.int().min(0).max(1000), id: z.string().max(64) })
  .strict() satisfies z.ZodType<PlaceCursor>;
