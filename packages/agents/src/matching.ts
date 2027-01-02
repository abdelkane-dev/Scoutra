/**
 * Rapprochement d'établissements : score à la Fellegi-Sunter (approche de Splink, réécrite ici :
 * poids d'accord et de désaccord par comparaison, additionnés en log2), sur le nom normalisé
 * (trigrammes, comme pg_trgm), le téléphone, le domaine et la distance. Les chaînes et
 * franchises (même marque ou même domaine, adresses distantes) restent des établissements
 * distincts. Chaque décision est expliquée (`reasons`).
 */
import { normalizeName } from './text';

export interface Establishment {
  name: string;
  city?: string | null;
  domain?: string | null;
  /** Numéros sous une forme canonique (E.164 ou empreintes) : comparés par égalité. */
  phones?: readonly string[];
  lat?: number | null;
  lon?: number | null;
}

export interface Match {
  same: boolean;
  /** Probabilité estimée (0 à 1). */
  score: number;
  /** Établissement distinct de la même enseigne (même domaine ou nom, ailleurs). */
  branch: boolean;
  reasons: string[];
}

/** Au-delà, deux points sont deux établissements, quels que soient le nom ou le domaine. */
export const BRANCH_DISTANCE_M = 500;
const THRESHOLD = 4;
const PRIOR = -6;

function trigrams(s: string): Set<string> {
  const out = new Set<string>();
  for (const word of s.split(' ').filter(Boolean)) {
    const w = `  ${word} `;
    for (let i = 0; i <= w.length - 3; i++) out.add(w.slice(i, i + 3));
  }
  return out;
}

/** Similarité de trigrammes (Jaccard) entre deux noms, sans formes juridiques ni accents. */
export function nameSimilarity(a: string, b: string): number {
  const x = trigrams(normalizeName(a) || a.toLowerCase());
  const y = trigrams(normalizeName(b) || b.toLowerCase());
  if (!x.size || !y.size) return 0;
  let common = 0;
  for (const t of x) if (y.has(t)) common++;
  return common / (x.size + y.size - common);
}

/** Distance à vol d'oiseau en mètres ; undefined sans les quatre coordonnées. */
export function distanceMeters(a: Establishment, b: Establishment): number | undefined {
  if (a.lat == null || a.lon == null || b.lat == null || b.lon == null) return undefined;
  const rad = Math.PI / 180;
  const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.sqrt(x * x + y * y) * 6_371_000;
}

export function matchEstablishments(a: Establishment, b: Establishment): Match {
  const reasons: string[] = [];
  let w = PRIOR;
  const add = (weight: number, reason: string) => {
    w += weight;
    reasons.push(reason);
  };

  const pa = a.phones ?? [];
  const pb = new Set(b.phones ?? []);
  const phone = pa.some((p) => pb.has(p));
  if (phone) add(7, 'phone');
  else if (pa.length && pb.size) add(-1, 'phone_differs');

  const domain = !!a.domain && a.domain === b.domain;
  if (domain) add(4, 'domain');
  else if (a.domain && b.domain) add(-3, 'domain_differs');

  const sim = nameSimilarity(a.name, b.name);
  if (sim >= 0.9) add(6, 'name_exact');
  else if (sim >= 0.65) add(4, 'name_close');
  else if (sim >= 0.45) add(1, 'name_similar');
  else add(-4, 'name_differs');

  const meters = distanceMeters(a, b);
  const ca = a.city ? normalizeName(a.city) : '';
  const cb = b.city ? normalizeName(b.city) : '';
  let far = false;
  if (meters !== undefined) {
    if (meters <= 50) add(4, 'same_place');
    else if (meters <= 200) add(2, 'nearby');
    else if (meters > BRANCH_DISTANCE_M) {
      far = true;
      reasons.push('distant');
    }
  } else if (ca && cb) {
    if (ca === cb) add(1, 'same_city');
    else add(-3, 'other_city');
  }

  const score = 1 / (1 + 2 ** -w);
  const same = !far && w >= THRESHOLD;
  const brand = domain || sim >= 0.9;
  const elsewhere = far || (meters === undefined && !!ca && !!cb && ca !== cb);
  return { same, score, branch: !same && brand && elsewhere, reasons };
}

/** Suffixe de clé d'un établissement d'enseigne (ville, sinon position arrondie). */
export function branchSuffix(e: Establishment): string {
  const city = e.city ? normalizeName(e.city) : '';
  const place = e.lat != null && e.lon != null ? `${e.lat.toFixed(3)},${e.lon.toFixed(3)}` : '';
  return [city, place].filter(Boolean).join('@') || normalizeName(e.name);
}
