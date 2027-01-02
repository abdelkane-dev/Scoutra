import { dedupeKey, matchEstablishments } from '@scoutra/agents';
import { indexMinConfidence, type PlaceIndex } from '@scoutra/connectors';
import {
  inArray,
  placeChanges,
  schema,
  searchPlaces,
  withTenant,
  type Database,
  type PlaceRow,
} from '@scoutra/db';

const MAX_PAGES = 10;

/**
 * Index local pour le worker : ne renvoie que des établissements que l'organisation n'a PAS déjà
 * (une nouvelle recherche, ou une mission, avance dans l'index au lieu de relire les mêmes).
 */
export function orgPlaceIndex(db: Database, orgId: string): PlaceIndex {
  return {
    async search(q) {
      const out: PlaceRow[] = [];
      let after: { confidence: number; id: string } | undefined;
      for (let page = 0; page < MAX_PAGES && out.length < q.limit; page++) {
        const rows = await searchPlaces(
          db,
          {
            country: q.country,
            city: q.city,
            q: q.q,
            categories: q.categories,
            noWebsite: q.noWebsite,
            minConfidence: Math.round(indexMinConfidence() * 1000),
          },
          { limit: q.limit, after },
        );
        if (rows.length === 0) break;
        const keys = rows.map((r) =>
          dedupeKey({
            websiteDomain: r.websiteDomain ?? undefined,
            externalId: `overture:${r.id}`,
            displayName: r.name,
            countryCode: r.countryCode as 'SN',
            attributes: {},
          }),
        );
        const known = await withTenant(db, { orgId }, (tx) =>
          tx
            .select({
              key: schema.prospects.dedupeKey,
              name: schema.prospects.displayName,
              city: schema.prospects.city,
              domain: schema.prospects.websiteDomain,
              attributes: schema.prospects.attributes,
            })
            .from(schema.prospects)
            .where(inArray(schema.prospects.dedupeKey, keys)),
        );
        const byKey = new Map(known.map((k) => [k.key, k]));
        out.push(
          ...rows.filter((r, i) => {
            const k = byKey.get(keys[i]!);
            if (!k) return true;
            // Même domaine mais autre adresse : un autre établissement de l'enseigne.
            const a = (k.attributes ?? {}) as { lat?: number; lon?: number; externalId?: string };
            if (a.externalId === `overture:${r.id}`) return false;
            return matchEstablishments(
              { name: k.name, city: k.city, domain: k.domain, lat: a.lat, lon: a.lon },
              {
                name: r.name,
                city: r.city,
                domain: r.websiteDomain,
                lat: r.lat,
                lon: r.lon,
              },
            ).branch;
          }),
        );
        const last = rows[rows.length - 1]!;
        after = { confidence: last.confidence, id: last.id };
        if (rows.length < q.limit) break;
      }
      const page = out.slice(0, q.limit);
      const changes = await placeChanges(
        db,
        page.map((p) => p.id),
      );
      return page.map((p) => ({ ...p, newListing: changes.get(p.id)?.change === 'new' }));
    },
  };
}
