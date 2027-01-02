import type { RawCandidate } from '@scoutra/connectors';
import { normalizeDomain } from '@scoutra/connectors';
import { branchSuffix, matchEstablishments, type Establishment } from './matching';
import { normalizeName } from './text';

/**
 * Clé de déduplication multi-identifiants (étude concurrents §6.8), par ordre de fiabilité :
 * domaine normalisé → n° de registre → identifiant de la source → nom + ville + pays normalisés.
 * Pour un signal public (post), l'URL est la clé : aucun rapprochement d'identité n'est tenté.
 */
export function dedupeKey(
  c: Pick<
    RawCandidate,
    | 'websiteDomain'
    | 'registryId'
    | 'externalId'
    | 'displayName'
    | 'city'
    | 'countryCode'
    | 'sourceUrl'
    | 'attributes'
  >,
): string {
  if (c.attributes?.publicSignalOnly && c.sourceUrl) return `url:${c.sourceUrl.slice(0, 480)}`;
  const domain = normalizeDomain(c.websiteDomain);
  if (domain) return `dom:${domain}`;
  if (c.registryId) return `reg:${c.countryCode}:${c.registryId.replace(/\s+/g, '')}`;
  if (c.externalId) return `ext:${c.externalId.slice(0, 480)}`;
  const name = normalizeName(c.displayName) || c.displayName.toLowerCase().slice(0, 100);
  const city = c.city ? normalizeName(c.city) : '';
  return `name:${c.countryCode}:${name}:${city}`.slice(0, 500);
}

export const establishmentOf = (c: RawCandidate): Establishment => ({
  name: c.displayName,
  city: c.city,
  domain: normalizeDomain(c.websiteDomain),
  phones: c.phones.map((p) => p.replace(/[^\d+]/g, '').replace(/^00/, '+')),
  lat: c.lat,
  lon: c.lon,
});

export interface Group {
  key: string;
  primary: RawCandidate;
  sources: RawCandidate[];
}

function absorb(into: Group, s: RawCandidate) {
  const primary = into.primary;
  into.sources.push(s);
  primary.websiteDomain ??= s.websiteDomain;
  primary.registryId ??= s.registryId;
  primary.city ??= s.city;
  primary.address ??= s.address;
  primary.category ??= s.category;
  primary.lat ??= s.lat;
  primary.lon ??= s.lon;
  primary.phones = [...new Set([...primary.phones, ...s.phones])];
  primary.emails = [...new Set([...primary.emails, ...s.emails])];
  primary.signals = [...primary.signals, ...s.signals];
}

/**
 * Fusionne les candidats d'un même établissement (plusieurs sources) en gardant toutes les
 * preuves : même clé, ou rapprochement probabiliste. Les établissements distincts d'une même
 * enseigne (même domaine, ailleurs) reçoivent chacun leur clé.
 */
export function mergeCandidates(list: RawCandidate[]): Group[] {
  const groups: Group[] = [];
  const keys = new Map<string, Group>();
  for (const c of list) {
    let key = dedupeKey(c);
    const publicSignal = key.startsWith('url:');
    let target = keys.get(key);
    const branch =
      !!target && !publicSignal
        ? matchEstablishments(establishmentOf(target.primary), establishmentOf(c)).branch
        : false;
    if (branch) {
      key = `${key}#${branchSuffix(establishmentOf(c))}`.slice(0, 500);
      target = keys.get(key);
    }
    if (!target && !publicSignal)
      target = groups.find(
        (g) =>
          g.primary.countryCode === c.countryCode &&
          !g.primary.attributes?.publicSignalOnly &&
          matchEstablishments(establishmentOf(g.primary), establishmentOf(c)).same,
      );
    if (target) {
      absorb(target, c);
      keys.set(key, target);
      continue;
    }
    const group = { key, primary: { ...c }, sources: [c] };
    groups.push(group);
    keys.set(key, group);
  }
  return groups;
}
