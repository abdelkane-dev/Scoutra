/**
 * Somme SQL (bigint/numeric renvoyée en texte) → number JS. Au-delà de la plage entière sûre,
 * on plafonne plutôt que de perdre en précision ou de lever une erreur.
 */
export function sumToNumber(v: string | number | bigint | null | undefined): number {
  if (v === null || v === undefined || v === '') return 0;
  const n = typeof v === 'bigint' ? Number(v) : Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(Math.min(n, Number.MAX_SAFE_INTEGER), -Number.MAX_SAFE_INTEGER);
}
