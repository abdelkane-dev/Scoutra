/**
 * Lecture d'un enregistrement Overture Maps « places » (pure, testée). Deux formes acceptées :
 * ligne brute (export DuckDB en JSON) ou entité GeoJSON (`overturemaps download -f geojsonseq`).
 * Tout est traité comme donnée NON FIABLE : longueurs bornées, URL et formats filtrés.
 */
import { createHash } from 'node:crypto';
import { normalizeSearch } from '@scoutra/core';
import { z } from 'zod';
import { clip, isCompanyDomain, normalizeDomain, safeHttpUrl } from './util';

const list = z
  .array(z.unknown())
  .nullish()
  .transform((a) => (a ?? []).filter((x): x is string => typeof x === 'string'));
const str = z.string().nullish();

const placeSchema = z.object({
  id: z.string().min(1).max(64),
  names: z.object({ primary: str }).nullish(),
  confidence: z.number().min(0).max(1).nullish(),
  operating_status: str,
  basic_category: str,
  taxonomy: z.object({ primary: str, hierarchy: list, alternates: list }).nullish(),
  categories: z.object({ primary: str, alternate: list }).nullish(),
  addresses: z
    .array(z.object({ freeform: str, locality: str, postcode: str, region: str, country: str }))
    .nullish(),
  websites: list,
  emails: list,
  phones: list,
  socials: list,
  sources: z.array(z.object({ dataset: str, license: str })).nullish(),
  bbox: z.object({ xmin: z.number(), ymin: z.number() }).nullish(),
});

export interface IndexPlaceRecord {
  id: string;
  countryCode: string;
  name: string;
  nameSearch: string;
  category: string | null;
  categories: string[];
  city: string | null;
  citySearch: string | null;
  region: string | null;
  postcode: string | null;
  address: string | null;
  websiteDomain: string | null;
  websites: string[];
  phones: string[];
  emails: string[];
  socials: string[];
  confidence: number;
  lat: number | null;
  lon: number | null;
  licenses: string[];
  datasets: string[];
}

const uniq = (a: string[], max: number) => [...new Set(a)].slice(0, max);
const EMAIL = /^[^\s@<>",;]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,24}$/;
const PHONE = /^\+?[0-9][0-9 ().-]{5,24}$/;

/**
 * Catégories écartées à l'import : lieux sans exploitant commercial à prospecter (mobilier urbain,
 * nature, monuments). Liste extensible avec `--exclude-category`.
 */
export const EXCLUDED_CATEGORIES: ReadonlySet<string> = new Set([
  'atm',
  'bus_stop',
  'parking',
  'parking_lot',
  'public_toilet',
  'public_restroom',
  'post_box',
  'drinking_water',
  'electric_vehicle_charging_station',
  'landmark_and_historical_building',
  'monument',
  'park',
  'cemetery',
  'bridge',
  'lake',
  'river',
  'mountain',
  'beach',
  'forest',
  'public_plaza',
]);

/**
 * Seuil de confiance Overture appliqué quand le résultat est SERVI (recherche, aperçu,
 * enrichissement), entre 0 et 1 : `SCOUTRA_INDEX_MIN_CONFIDENCE`, 0,5 par défaut. La confiance
 * Overture mesure l'existence du lieu, pas l'exactitude de ses coordonnées.
 */
export function indexMinConfidence(env: Record<string, string | undefined> = process.env): number {
  const raw = env.SCOUTRA_INDEX_MIN_CONFIDENCE?.trim();
  const v = raw ? Number(raw) : Number.NaN;
  return v >= 0 && v <= 1 ? v : 0.5;
}

/** Motif d'exclusion d'une ligne (compté dans le rapport d'import). */
export type SkipReason = 'invalid' | 'no_name' | 'no_country' | 'other_country' | 'closed';

export function parseOvertureRecord(
  raw: unknown,
  opts: { country?: string } = {},
): { place: IndexPlaceRecord } | { skip: SkipReason; id?: string } {
  const feature = raw as { type?: unknown; properties?: object; geometry?: unknown } | null;
  const isFeature = feature?.type === 'Feature';
  const r = placeSchema.safeParse(
    isFeature
      ? { id: (feature as { id?: unknown }).id, ...(feature.properties ?? {}) }
      : (raw as unknown),
  );
  if (!r.success) return { skip: 'invalid' };
  const p = r.data;
  const name = clip(p.names?.primary, 300);
  const nameSearch = name ? normalizeSearch(name) : '';
  if (!name || !nameSearch) return { skip: 'no_name' };
  const a = p.addresses?.[0];
  const country = a?.country?.toUpperCase();
  if (!country || !/^[A-Z]{2}$/.test(country)) return { skip: 'no_country' };
  if (opts.country && country !== opts.country) return { skip: 'other_country' };
  if (p.operating_status && /closed/i.test(p.operating_status)) return { skip: 'closed', id: p.id };
  const category = clip(p.taxonomy?.primary ?? p.categories?.primary ?? p.basic_category, 80);
  const categories = uniq(
    [
      category,
      p.basic_category,
      ...(p.taxonomy?.hierarchy ?? []),
      ...(p.taxonomy?.alternates ?? []),
      ...(p.categories?.alternate ?? []),
    ].filter((c): c is string => !!c && /^[a-z0-9_]{2,80}$/.test(c)),
    12,
  );
  const websites = uniq(
    p.websites.map((w) => safeHttpUrl(w)).filter((w): w is string => !!w),
    3,
  );
  const point = isFeature
    ? (feature.geometry as { coordinates?: unknown } | undefined)?.coordinates
    : p.bbox
      ? [p.bbox.xmin, p.bbox.ymin]
      : undefined;
  const [lon, lat] = Array.isArray(point) ? (point as unknown[]) : [];
  const city = clip(a?.locality, 200);
  return {
    place: {
      id: p.id,
      countryCode: country,
      name,
      nameSearch,
      category: category ?? null,
      categories,
      city: city ?? null,
      citySearch: city ? normalizeSearch(city).slice(0, 200) : null,
      region: clip(a?.region, 100) ?? null,
      postcode: clip(a?.postcode, 40) ?? null,
      address: clip(a?.freeform, 300) ?? null,
      // Un réseau social ou un annuaire n'est pas « le site » de l'entreprise.
      websiteDomain:
        websites.map((w) => normalizeDomain(w)).find((d) => isCompanyDomain(d)) ?? null,
      websites,
      phones: uniq(
        p.phones.map((x) => x.trim()).filter((x) => PHONE.test(x)),
        3,
      ),
      emails: uniq(
        p.emails.map((x) => x.trim().toLowerCase()).filter((x) => EMAIL.test(x)),
        3,
      ),
      socials: uniq(
        p.socials.map((s) => safeHttpUrl(s)).filter((s): s is string => !!s),
        4,
      ),
      confidence: Math.round((p.confidence ?? 0) * 1000),
      lat: typeof lat === 'number' ? lat : null,
      lon: typeof lon === 'number' ? lon : null,
      licenses: uniq(
        (p.sources ?? []).map((s) => s.license).filter((l): l is string => !!l),
        6,
      ),
      datasets: uniq(
        (p.sources ?? []).map((s) => s.dataset).filter((d): d is string => !!d),
        6,
      ),
    },
  };
}

/**
 * Forme unique d'une valeur à retirer (revue M6) : un numéro est réduit à « + » et aux chiffres,
 * le reste en minuscules. Utilisée à l'import, à l'exclusion et à la suppression en base.
 */
export function normalizeExclusion(value: string): string {
  const v = value.trim().toLowerCase();
  if (!/^\+?[\d\s().-]{6,}$/.test(v)) return v;
  const digits = v.replace(/\D/g, '');
  return `+${v.startsWith('00') ? digits.slice(2) : digits}`;
}

/** Empreinte d'une valeur retirée de l'index : identique à l'import et au retrait. */
export function indexExclusionHash(value: string): string {
  return createHash('sha256').update(normalizeExclusion(value)).digest('hex');
}

/** Retire d'une ligne ce qu'une personne a fait retirer ; null si la fiche entière doit sortir. */
export function applyExclusions(
  p: IndexPlaceRecord,
  excluded: ReadonlySet<string>,
): IndexPlaceRecord | null {
  if (excluded.size === 0) return p;
  const gone = (v: string) => excluded.has(indexExclusionHash(v));
  if (gone(p.id) || (p.websiteDomain && gone(p.websiteDomain))) return null;
  return {
    ...p,
    emails: p.emails.filter((e) => !gone(e) && !gone(e.split('@')[1]!)),
    phones: p.phones.filter((n) => !gone(n)),
  };
}
