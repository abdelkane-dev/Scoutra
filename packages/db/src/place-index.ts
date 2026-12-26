/**
 * Requêtes de l'index de lieux (table publique, lecture seule pour l'application) et écriture
 * réservée à l'importeur (connexion propriétaire). Toutes paramétrées par Drizzle.
 */
import {
  and,
  arrayOverlaps,
  asc,
  desc,
  eq,
  gt,
  inArray,
  lt,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { Database, Transaction } from './client';
import { indexExclusions, indexImports, indexPlaces } from './schema';

export type PlaceRow = typeof indexPlaces.$inferSelect;
export type PlaceInsert = typeof indexPlaces.$inferInsert;

export interface PlaceFilters {
  country?: string;
  /** Texte DÉJÀ normalisé (normalizeSearch). */
  q?: string;
  categories?: string[];
  /** Ville déjà normalisée (début du nom). */
  city?: string;
  has?: ('email' | 'phone' | 'website')[];
  /** Sans site web (cible « création de site »). */
  noWebsite?: boolean;
  minConfidence?: number;
}

export interface PlaceCursor {
  confidence: number;
  id: string;
}

/** Échappe les jokers d'un motif LIKE (la valeur reste un paramètre). */
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

function where(f: PlaceFilters): (SQL | undefined)[] {
  const t = indexPlaces;
  return [
    f.country ? eq(t.countryCode, f.country) : undefined,
    f.q
      ? or(
          sql`${t.nameSearch} like ${`%${likeEscape(f.q)}%`}`,
          arrayOverlaps(t.categories, [f.q.replace(/ /g, '_')]),
        )
      : undefined,
    f.categories?.length ? arrayOverlaps(t.categories, f.categories) : undefined,
    f.city ? sql`${t.citySearch} like ${`${likeEscape(f.city)}%`}` : undefined,
    f.has?.includes('email') ? sql`cardinality(${t.emails}) > 0` : undefined,
    f.has?.includes('phone') ? sql`cardinality(${t.phones}) > 0` : undefined,
    f.has?.includes('website') ? sql`${t.websiteDomain} is not null` : undefined,
    f.noWebsite ? sql`${t.websiteDomain} is null` : undefined,
    f.minConfidence ? sql`${t.confidence} >= ${f.minConfidence}` : undefined,
  ];
}

/** Durée maximale d'une requête d'index (revue M5) : la connexion est rendue au pool. */
const QUERY_TIMEOUT_MS = 3000;
function bounded<T>(db: Database | Transaction, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('statement_timeout', ${String(QUERY_TIMEOUT_MS)}, true)`,
    );
    return fn(tx);
  });
}

/** Page de résultats, meilleure confiance d'abord (curseur : confiance + identifiant). */
export async function searchPlaces(
  db: Database | Transaction,
  f: PlaceFilters,
  o: { limit: number; after?: PlaceCursor },
): Promise<PlaceRow[]> {
  const t = indexPlaces;
  const after = o.after
    ? or(
        lt(t.confidence, o.after.confidence),
        and(eq(t.confidence, o.after.confidence), gt(t.id, o.after.id)),
      )
    : undefined;
  return bounded(db, (tx) =>
    tx
      .select()
      .from(t)
      .where(and(...where(f), after))
      .orderBy(desc(t.confidence), asc(t.id))
      .limit(o.limit),
  );
}

export async function placesByIds(db: Database | Transaction, ids: string[]): Promise<PlaceRow[]> {
  if (ids.length === 0) return [];
  return db.select().from(indexPlaces).where(inArray(indexPlaces.id, ids));
}

export async function placesByDomain(
  db: Database | Transaction,
  domain: string,
  country?: string,
): Promise<PlaceRow[]> {
  return db
    .select()
    .from(indexPlaces)
    .where(
      and(
        eq(indexPlaces.websiteDomain, domain),
        country ? eq(indexPlaces.countryCode, country) : undefined,
      ),
    )
    .orderBy(desc(indexPlaces.confidence))
    .limit(5);
}

/** Comptage borné (réponse instantanée) : au-delà de `cap`, `capped: true`. */
export async function countPlaces(
  db: Database | Transaction,
  f: PlaceFilters,
  cap = 10_000,
): Promise<{ total: number; capped: boolean }> {
  const [row] = await bounded(db, (tx) => {
    const inner = tx
      .select({ x: sql<number>`1`.as('x') })
      .from(indexPlaces)
      .where(and(...where(f)))
      .limit(cap + 1)
      .as('bounded');
    return tx.select({ n: sql<string>`count(*)` }).from(inner);
  });
  const n = Number(row?.n ?? 0);
  return { total: Math.min(n, cap), capped: n > cap };
}

/** Catégories les plus fréquentes d'un pays (aide à la saisie). */
export async function topCategories(db: Database | Transaction, country: string, limit = 50) {
  const n = sql<string>`count(*)`;
  const rows = await db
    .select({ category: indexPlaces.category, n })
    .from(indexPlaces)
    .where(and(eq(indexPlaces.countryCode, country), sql`${indexPlaces.category} is not null`))
    .groupBy(indexPlaces.category)
    .orderBy(desc(n))
    .limit(limit);
  return rows.map((r) => ({ category: r.category!, places: Number(r.n) }));
}

export async function indexCoverage(db: Database | Transaction) {
  return db.select().from(indexImports).orderBy(asc(indexImports.countryCode));
}

/** Pays disposant de données (sélection du connecteur d'index). */
export async function indexCountries(db: Database | Transaction): Promise<Set<string>> {
  const rows = await db.select({ c: indexImports.countryCode }).from(indexImports);
  return new Set(rows.map((r) => r.c));
}

// ---- Importeur (rôle propriétaire) ----------------------------------------------------------

export async function excludedHashes(db: Database): Promise<Set<string>> {
  const rows = await db.select().from(indexExclusions);
  return new Set(rows.map((r) => r.valueHash));
}

/** Retrait immédiat (effacement, opposition) et pour tous les imports suivants. */
export async function excludeFromIndex(
  db: Database,
  hashes: string[],
  values: string[],
): Promise<void> {
  if (hashes.length === 0) return;
  const t = indexPlaces;
  await db
    .insert(indexExclusions)
    .values(hashes.map((valueHash) => ({ valueHash })))
    .onConflictDoNothing();
  for (const v of values) {
    const lower = v.toLowerCase();
    await db.delete(t).where(or(eq(t.id, v), eq(t.websiteDomain, lower)));
    await db
      .update(t)
      .set({ emails: sql`array_remove(${t.emails}, ${lower})` })
      .where(arrayOverlaps(t.emails, [lower]));
    // Numéros : comparaison sur la forme réduite, quel que soit le format enregistré.
    if (/^\+\d{6,}$/.test(v)) {
      const reduced = sql`'+' || regexp_replace(regexp_replace(x, '[^0-9]', '', 'g'), '^00', '')`;
      await db
        .update(t)
        .set({
          phones: sql`array(select x from unnest(${t.phones}) x where ${reduced} <> ${v})`,
        })
        .where(sql`exists (select 1 from unnest(${t.phones}) x where ${reduced} = ${v})`);
    }
  }
}

export async function upsertPlaces(db: Database, rows: PlaceInsert[]): Promise<void> {
  if (rows.length === 0) return;
  const t = indexPlaces;
  const excluded = (c: { name: string }) => sql`excluded.${sql.identifier(c.name)}`;
  const set = Object.fromEntries(
    (
      [
        'countryCode',
        'name',
        'nameSearch',
        'category',
        'categories',
        'city',
        'citySearch',
        'region',
        'postcode',
        'address',
        'websiteDomain',
        'websites',
        'phones',
        'emails',
        'socials',
        'confidence',
        'lat',
        'lon',
        'licenses',
        'datasets',
        'release',
      ] as const
    ).map((k) => [k, excluded(t[k])]),
  );
  await db.insert(t).values(rows).onConflictDoUpdate({ target: t.id, set });
}

/** Fin d'import d'un pays : lignes des versions précédentes retirées, couverture enregistrée. */
export async function finishImport(
  db: Database,
  o: { country: string; release: string; origin: 'overture' | 'sample'; prune: boolean },
): Promise<typeof indexImports.$inferInsert> {
  const t = indexPlaces;
  return db.transaction(async (tx) => {
    if (o.prune)
      await tx.delete(t).where(and(eq(t.countryCode, o.country), ne(t.release, o.release)));
    const [s] = await tx
      .select({
        places: sql<string>`count(*)`,
        withEmail: sql<string>`count(*) filter (where cardinality(${t.emails}) > 0)`,
        withPhone: sql<string>`count(*) filter (where cardinality(${t.phones}) > 0)`,
        withWebsite: sql<string>`count(*) filter (where ${t.websiteDomain} is not null)`,
      })
      .from(t)
      .where(eq(t.countryCode, o.country));
    const row = {
      countryCode: o.country,
      release: o.release,
      origin: o.origin,
      places: Number(s?.places ?? 0),
      withEmail: Number(s?.withEmail ?? 0),
      withPhone: Number(s?.withPhone ?? 0),
      withWebsite: Number(s?.withWebsite ?? 0),
      importedAt: new Date(),
    };
    await tx
      .insert(indexImports)
      .values(row)
      .onConflictDoUpdate({ target: indexImports.countryCode, set: row });
    return row;
  });
}
