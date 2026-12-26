import { dedupeKey } from '@scoutra/agents';
import type { PlaceIndex } from '@scoutra/connectors';
import {
  inArray,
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
        const known = new Set(
          await withTenant(db, { orgId }, async (tx) =>
            (
              await tx
                .select({ k: schema.prospects.dedupeKey })
                .from(schema.prospects)
                .where(inArray(schema.prospects.dedupeKey, keys))
            ).map((r) => r.k),
          ),
        );
        out.push(...rows.filter((_, i) => !known.has(keys[i]!)));
        const last = rows[rows.length - 1]!;
        after = { confidence: last.confidence, id: last.id };
        if (rows.length < q.limit) break;
      }
      return out.slice(0, q.limit);
    },
  };
}
