import type { ConnectorCtx, SourceConnector } from '../types';
import { ConnectorError } from '../types';
import { clip, parseJson, safeHttpUrl } from '../util';

/** Champs relus EN DIRECT (affichage seulement, jamais enregistrés). */
export const PLACES_DETAILS_MASK = [
  'id',
  'displayName',
  'formattedAddress',
  'websiteUri',
  'internationalPhoneNumber',
  'googleMapsUri',
  'businessStatus',
].join(',');

interface Place {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  websiteUri?: string;
  internationalPhoneNumber?: string;
  businessStatus?: string;
  googleMapsUri?: string;
}

export interface LivePlace {
  name: string | null;
  address: string | null;
  phone: string | null;
  website: string | null;
  mapsUrl: string | null;
  businessStatus: string | null;
}

/** Identifiant de lieu Google (`place_id`), seul élément que la politique permet de conserver. */
export const PLACE_ID_RE = /^[A-Za-z0-9_-]{10,200}$/;

/** Fiche relue à la demande chez Google (clé du client ou de la plateforme). Rien n'est stocké. */
export async function fetchPlaceDetails(placeId: string, ctx: ConnectorCtx): Promise<LivePlace> {
  const key = ctx.key('google_places');
  if (!key) throw new ConnectorError('google_places', 'auth', false);
  if (!PLACE_ID_RE.test(placeId)) throw new ConnectorError('google_places', 'invalid_query', false);
  const res = await ctx.http.request(`https://places.googleapis.com/v1/places/${placeId}`, {
    headers: { 'x-goog-api-key': key, 'x-goog-fieldmask': PLACES_DETAILS_MASK },
  });
  const p = parseJson<Place>('google_places', res);
  return {
    name: clip(p.displayName?.text, 300) ?? null,
    address: clip(p.formattedAddress, 300) ?? null,
    phone: clip(p.internationalPhoneNumber, 40) ?? null,
    website: safeHttpUrl(p.websiteUri) ?? null,
    mapsUrl: safeHttpUrl(p.googleMapsUri) ?? null,
    businessStatus: clip(p.businessStatus, 40) ?? null,
  };
}

/**
 * Google Places : consultation EN DIRECT uniquement. La politique Places interdit de conserver ou
 * redistribuer le contenu (seul `place_id` est durable) : le connecteur n'alimente plus les
 * recherches (`rights.store = false`) et `search` ne renvoie aucune donnée à enregistrer.
 */
export const googlePlacesConnector: SourceConnector = {
  manifest: {
    code: 'google_places',
    name: { fr: 'Google Places API (New)', en: 'Google Places API (New)' },
    version: '2',
    role: 'enrich',
    prospectKinds: ['company', 'nonprofit', 'public_buyer'],
    models: 'all',
    countries: 'WORLD',
    legalStatus: 'official_api',
    defaultLegalBasis: 'legitimate_interest',
    costMicroUsdPerRequest: 20_000, // Place Details Enterprise : 20 $ / 1 000 requêtes
    costTier: 'paid',
    requiresKey: 'google_places',
    rateLimit: { perSecond: 5 },
    availableIn: ['saas', 'license'],
    signals: [],
    legalNotes:
      'API officielle Google : consultation en direct avec attribution « Google Maps » ; seul place_id est conservé ; ni export, ni API, ni webhook.',
  },
  buildQueries() {
    return [];
  },
  async search() {
    return { candidates: [], billableRequests: 0 };
  },
};
