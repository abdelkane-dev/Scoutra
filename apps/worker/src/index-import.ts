/**
 * Importeur de l'index Overture Maps (un pays à la fois), avec le rôle PROPRIÉTAIRE :
 *   pnpm index:import --file sn.geojsonseq --country SN --release 2026-12-16.0
 * `--sample` marque les données comme échantillon synthétique ; `--no-prune` garde les lignes des
 * versions précédentes (import partiel : une seule ville, par exemple).
 * `--exclude valeur` retire définitivement un domaine, un email, un téléphone ou un identifiant.
 */
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { matchEstablishments, normalizePhone } from '@scoutra/agents';
import { loadEnv, migrateEnvSchema } from '@scoutra/config';
import {
  EXCLUDED_CATEGORIES,
  applyExclusions,
  indexExclusionHash,
  normalizeExclusion,
  parseOvertureRecord,
} from '@scoutra/connectors';
import {
  createDb,
  duplicatePairs,
  excludeFromIndex,
  excludedHashes,
  finishImport,
  importedRelease,
  markMerged,
  placesByIds,
  prunePlaces,
  recordClosed,
  recordNew,
  resetMerges,
  unmergePlace,
  upsertPlaces,
  type Database,
  type PlaceInsert,
  type PlaceRow,
} from '@scoutra/db';

export interface ImportOptions {
  country: string;
  release: string;
  origin?: 'overture' | 'sample';
  prune?: boolean;
  /** Rapprochement des doublons (oui par défaut). */
  dedupe?: boolean;
  excludeCategories?: ReadonlySet<string>;
  minConfidence?: number;
}

export interface ImportReport {
  read: number;
  imported: number;
  skipped: Record<string, number>;
  coverage: Awaited<ReturnType<typeof finishImport>>;
  /** Fiches marquées comme doublons (rapprochement probabiliste). */
  merged: number;
  /** Lieux apparus depuis la version précédente, et lieux annoncés fermés. */
  added: number;
  closed: number;
}

/** Regroupe les paires reconnues ; la fiche la plus fiable de chaque groupe est conservée. */
export async function dedupeCountry(db: Database, country: string): Promise<number> {
  await resetMerges(db, country);
  const pairs = await duplicatePairs(db, country);
  const ids = [...new Set(pairs.flat())];
  const places = new Map<string, PlaceRow>();
  for (let i = 0; i < ids.length; i += 1000)
    for (const p of await placesByIds(db, ids.slice(i, i + 1000))) places.set(p.id, p);
  const features = (p: PlaceRow) => ({
    name: p.name,
    city: p.city,
    domain: p.websiteDomain,
    phones: p.phones.map((n) => normalizePhone(n, p.countryCode)),
    lat: p.lat,
    lon: p.lon,
  });
  const rank = (p: PlaceRow) => p.confidence * 10 + Math.min(p.emails.length + p.phones.length, 9);
  // Meilleures fiches d'abord : une fiche absorbée ne sert jamais de référence (pas de chaîne).
  const matches = pairs
    .flatMap(([x, y]) => {
      const a = places.get(x);
      const b = places.get(y);
      if (!a || !b) return [];
      const m = matchEstablishments(features(a), features(b));
      if (!m.same) return [];
      const [keep, drop] = rank(a) >= rank(b) ? [a, b] : [b, a];
      return [{ keep, drop, m }];
    })
    .sort((x, y) => rank(y.keep) - rank(x.keep) || x.keep.id.localeCompare(y.keep.id));
  const dropped = new Map<string, { id: string; into: string; score: number; reasons: string[] }>();
  for (const { keep, drop, m } of matches)
    if (!dropped.has(keep.id) && !dropped.has(drop.id))
      dropped.set(drop.id, {
        id: drop.id,
        into: keep.id,
        score: Math.round(m.score * 1000),
        reasons: m.reasons,
      });
  await markMerged(db, [...dropped.values()]);
  return dropped.size;
}

const BATCH = 500;

/** Import d'un flux de lignes NDJSON (une entité par ligne). Idempotent. */
export async function importPlaces(
  db: Database,
  lines: AsyncIterable<string>,
  o: ImportOptions,
): Promise<ImportReport> {
  const excluded = await excludedHashes(db);
  const previous = await importedRelease(db, o.country);
  const closed: string[] = [];
  const skipped: Record<string, number> = {};
  const skip = (r: string) => (skipped[r] = (skipped[r] ?? 0) + 1);
  const batch = new Map<string, PlaceInsert>();
  let read = 0;
  let imported = 0;
  const flush = async () => {
    await upsertPlaces(db, [...batch.values()]);
    imported += batch.size;
    batch.clear();
  };
  for await (const raw of lines) {
    // GeoJSON Text Sequences : un séparateur RS peut précéder chaque entité.
    const line = (raw.charCodeAt(0) === 0x1e ? raw.slice(1) : raw).trim();
    if (!line) continue;
    read++;
    if (line.length > 100_000) {
      skip('invalid');
      continue;
    }
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      skip('invalid');
      continue;
    }
    const r = parseOvertureRecord(value, { country: o.country });
    if ('skip' in r) {
      if (r.skip === 'closed' && r.id) closed.push(r.id);
      skip(r.skip);
      continue;
    }
    if (r.place.category && (o.excludeCategories ?? EXCLUDED_CATEGORIES).has(r.place.category)) {
      skip('excluded_category');
      continue;
    }
    if (r.place.confidence < (o.minConfidence ?? 0) * 1000) {
      skip('low_confidence');
      continue;
    }
    const place = applyExclusions(r.place, excluded);
    if (!place) {
      skip('excluded');
      continue;
    }
    // `firstSeenRelease` n'est écrit qu'à l'insertion : une mise à jour le laisse intact.
    batch.set(place.id, { ...place, release: o.release, firstSeenRelease: o.release });
    if (batch.size >= BATCH) await flush();
  }
  await flush();
  if (imported === 0) throw new Error('aucune ligne importée : rien n’est retiré ni enregistré');
  // Fermetures : signalées et retirées, même lors d'un import partiel.
  const gone = await recordClosed(db, o.country, o.release, closed);
  // Les versions périmées sont retirées AVANT le rapprochement, les compteurs calculés après.
  if (o.prune ?? true) await prunePlaces(db, o.country, o.release);
  const merged = o.dedupe === false ? 0 : await dedupeCountry(db, o.country);
  // « Nouveau » n'a de sens qu'entre deux imports complets de versions différentes.
  const added =
    (o.prune ?? true) && previous && previous !== o.release
      ? await recordNew(db, o.country, o.release)
      : 0;
  const coverage = await finishImport(db, {
    country: o.country,
    release: o.release,
    origin: o.origin ?? 'overture',
  });
  return { read, imported, skipped, coverage, merged, added, closed: gone };
}

async function main() {
  const { values } = parseArgs({
    options: {
      file: { type: 'string' },
      country: { type: 'string' },
      release: { type: 'string' },
      sample: { type: 'boolean', default: false },
      'no-prune': { type: 'boolean', default: false },
      'min-confidence': { type: 'string', default: '0.3' },
      'exclude-category': { type: 'string', multiple: true },
      'no-dedupe': { type: 'boolean', default: false },
      unmerge: { type: 'string', multiple: true },
      exclude: { type: 'string', multiple: true },
    },
  });
  const env = loadEnv(migrateEnvSchema);
  const handle = createDb(env.DATABASE_MIGRATOR_URL, { max: 2 });
  try {
    if (values.exclude?.length) {
      await excludeFromIndex(
        handle.db,
        values.exclude.map(indexExclusionHash),
        values.exclude.map(normalizeExclusion),
      );
      console.info(
        `[index] ${values.exclude.length} valeur(s) exclue(s) de l’index, maintenant et aux prochains imports`,
      );
      if (!values.file) return;
    }
    if (values.unmerge?.length) {
      for (const id of values.unmerge) await unmergePlace(handle.db, id);
      console.info(`[index] ${values.unmerge.length} fusion(s) défaite(s)`);
      if (!values.file) return;
    }
    const country = values.country?.toUpperCase();
    if (!values.file || !country || !/^[A-Z]{2}$/.test(country) || !values.release)
      throw new Error('usage : --file <ndjson> --country <CC> --release <aaaa-mm-jj.n>');
    const report = await importPlaces(
      handle.db,
      createInterface({ input: createReadStream(values.file, 'utf8'), crlfDelay: Infinity }),
      {
        country,
        release: values.release.slice(0, 20),
        origin: values.sample ? 'sample' : 'overture',
        prune: !values['no-prune'],
        minConfidence: Number(values['min-confidence']) || 0,
        dedupe: !values['no-dedupe'],
        excludeCategories: new Set([...EXCLUDED_CATEGORIES, ...(values['exclude-category'] ?? [])]),
      },
    );
    console.info(JSON.stringify(report, null, 2));
  } finally {
    await handle.close();
  }
}

if (process.argv[1] && /index-import\.(ts|js)$/.test(process.argv[1]))
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
