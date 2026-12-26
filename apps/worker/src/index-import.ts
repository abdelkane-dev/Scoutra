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
import { loadEnv, migrateEnvSchema } from '@scoutra/config';
import {
  applyExclusions,
  indexExclusionHash,
  normalizeExclusion,
  parseOvertureRecord,
} from '@scoutra/connectors';
import {
  createDb,
  excludeFromIndex,
  excludedHashes,
  finishImport,
  upsertPlaces,
  type Database,
  type PlaceInsert,
} from '@scoutra/db';

export interface ImportOptions {
  country: string;
  release: string;
  origin?: 'overture' | 'sample';
  prune?: boolean;
  minConfidence?: number;
}

export interface ImportReport {
  read: number;
  imported: number;
  skipped: Record<string, number>;
  coverage: Awaited<ReturnType<typeof finishImport>>;
}

const BATCH = 500;

/** Import d'un flux de lignes NDJSON (une entité par ligne). Idempotent. */
export async function importPlaces(
  db: Database,
  lines: AsyncIterable<string>,
  o: ImportOptions,
): Promise<ImportReport> {
  const excluded = await excludedHashes(db);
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
      skip(r.skip);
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
    batch.set(place.id, { ...place, release: o.release });
    if (batch.size >= BATCH) await flush();
  }
  await flush();
  if (imported === 0) throw new Error('aucune ligne importée : rien n’est retiré ni enregistré');
  const coverage = await finishImport(db, {
    country: o.country,
    release: o.release,
    origin: o.origin ?? 'overture',
    prune: o.prune ?? true,
  });
  return { read, imported, skipped, coverage };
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
