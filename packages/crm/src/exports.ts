import { ne, schema } from '@scoutra/db';
import type { SavedFilters } from './searches';

/** Un prospect en opposition ne sort jamais dans un export. */
export function notSuppressed() {
  return ne(schema.prospects.status, 'suppressed');
}

/**
 * Filtres conservés dans le journal des exports : le texte de recherche libre `q` (peut contenir
 * le nom d'une personne) n'est jamais stocké, pour que l'effacement ne laisse pas de trace.
 */
export function exportLogFilters(f: SavedFilters): Omit<SavedFilters, 'q'> {
  const { q: _q, ...rest } = f;
  return rest;
}
