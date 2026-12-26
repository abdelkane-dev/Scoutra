/**
 * Règles des requêtes d'index côté interface (docs/api.md) : pays obligatoire et `q` d'au moins
 * 3 lettres ou chiffres. Même normalisation que le serveur : on n'appelle l'API que si elle accepte.
 */
export const INDEX_MIN_QUERY = 3;

export function searchableLength(text: string): number {
  return text
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim().length;
}

export function indexTarget(input: { country?: string; q: string; city?: string }) {
  const q = input.q.trim().slice(0, 100).trim();
  if (!input.country || searchableLength(q) < INDEX_MIN_QUERY) return null;
  const city = input.city?.trim().slice(0, 100) ?? '';
  return { country: input.country, q, ...(city.length >= 2 ? { city } : {}) };
}
