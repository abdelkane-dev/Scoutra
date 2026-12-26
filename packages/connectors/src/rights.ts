/**
 * Droits de redistribution PAR SOURCE (concept v2, lot 0). `export` : fichiers CSV/XLSX ;
 * `api` : API publique, webhooks, MCP, n8n. Refus par défaut : une source inconnue n'est ni
 * exportée ni exposée. Toute évolution de ces valeurs se vérifie dans les conditions de la source.
 */
export type Redistribution = 'allowed' | 'attribution' | 'share_alike' | 'forbidden';
export type OutputChannel = 'export' | 'api';

export interface DataRights {
  redistribution: Redistribution;
  /** Le contenu peut-il être conservé en base (au-delà d'un identifiant) ? */
  store: boolean;
  display: boolean;
  export: boolean;
  api: boolean;
  attribution: string | null;
}

const rights = (
  redistribution: Redistribution,
  o: { store?: boolean; export?: boolean; api?: boolean; attribution?: string } = {},
): DataRights => ({
  redistribution,
  store: o.store ?? true,
  display: true,
  export: o.export ?? true,
  api: o.api ?? true,
  attribution: o.attribution ?? null,
});

/** Résultats de moteurs : droits de redistribution non confirmés (exclus de l'API). */
const SEARCH_UNCONFIRMED = rights('forbidden', { api: false });

export const SOURCE_RIGHTS: Readonly<Record<string, DataRights>> = {
  scoutra_index: rights('attribution', {
    attribution: '© Overture Maps Foundation (CDLA-Permissive-2.0, Apache-2.0, CC0-1.0)',
  }),
  website: rights('allowed'),
  companies_house: rights('allowed', { attribution: 'Companies House (UK)' }),
  fr_recherche_entreprises: rights('attribution', {
    attribution: 'Annuaire des Entreprises — Licence Ouverte 2.0',
  }),
  crtsh: rights('allowed'),
  // ODbL (partage à l'identique) : jamais dans un flux revendu tant qu'un juriste n'a pas tranché.
  osm_overpass: rights('share_alike', {
    api: false,
    attribution: '© les contributeurs OpenStreetMap (ODbL 1.0)',
  }),
  search_serper: SEARCH_UNCONFIRMED,
  search_tavily: SEARCH_UNCONFIRMED,
  search_searxng: SEARCH_UNCONFIRMED,
  // Conditions de l'API Brave : ni stockage, ni mise en cache, ni base de résultats.
  search_brave: rights('forbidden', { store: false, export: false, api: false }),
  // Enrichissement avec la clé du client : affiché à ce client, jamais redistribué.
  hunter: rights('forbidden', { export: false, api: false }),
  apollo: rights('forbidden', { export: false, api: false }),
  dropcontact: rights('forbidden', { export: false, api: false }),
  // Politique Places : seul `place_id` est conservable.
  google_places: rights('forbidden', {
    store: false,
    export: false,
    api: false,
    attribution: 'Google Maps',
  }),
};

const DENIED: DataRights = {
  redistribution: 'forbidden',
  store: false,
  display: true,
  export: false,
  api: false,
  attribution: null,
};

export function rightsFor(source: string): DataRights {
  return Object.hasOwn(SOURCE_RIGHTS, source) ? SOURCE_RIGHTS[source]! : DENIED;
}

export function canOutput(source: string, channel: OutputChannel): boolean {
  return rightsFor(source)[channel];
}

/** Sources dont le contenu ne doit pas rester en base (purge, exclusion des recherches). */
export const NON_STORABLE_SOURCES: readonly string[] = Object.entries(SOURCE_RIGHTS)
  .filter(([, r]) => !r.store)
  .map(([code]) => code);
