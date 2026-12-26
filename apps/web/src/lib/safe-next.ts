/** Base fictive : seule une URL relative à la même origine peut la conserver. */
const BASE = 'https://scoutra.invalid';

/**
 * Retourne `next` seulement s'il désigne un chemin de l'application (même origine).
 * Refuse les URL absolues, `//hôte`, `/\hôte`, les caractères de contrôle ou d'espacement
 * (ex. `/%09/evil.com`, `/\t/evil.com`) et tout ce qui changerait d'origine une fois résolu.
 */
export function safeNext(next: string | null | undefined, fallback = '/home'): string {
  if (!next || next.length > 2048 || !next.startsWith('/')) return fallback;
  let decoded: string;
  try {
    decoded = decodeURIComponent(next);
  } catch {
    return fallback;
  }
  // Caractères de contrôle ou espaces (bruts ou encodés) et barres obliques inverses : refus.
  for (const ch of decoded) {
    const code = ch.charCodeAt(0);
    if (code <= 0x20 || code === 0x7f || ch === '\\') return fallback;
  }
  if (decoded.startsWith('//')) return fallback;
  let url: URL;
  try {
    url = new URL(next, BASE);
  } catch {
    return fallback;
  }
  if (url.origin !== BASE) return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}
