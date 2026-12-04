/**
 * CSV sûr pour les tableurs (revue : injection de formules) : toute cellule commençant par
 * = + - @ tabulation ou retour chariot est préfixée d'une apostrophe ; guillemets doublés ;
 * séparateur virgule, fin de ligne CRLF, BOM UTF-8 pour Excel.
 */
/** Téléphone E.164 (+ puis chiffres) et nombre négatif simple : pas des formules, laissés tels quels. */
const SAFE_SIGNED = /^(\+\d{6,15}|-\d+(\.\d+)?)$/;

function needsFormulaGuard(s: string): boolean {
  if (SAFE_SIGNED.test(s)) return false;
  return /^[=+\-@\t\r]/.test(s);
}

export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  let s =
    typeof v === 'string'
      ? v
      : typeof v === 'number' || typeof v === 'boolean'
        ? String(v)
        : v instanceof Date
          ? v.toISOString()
          : JSON.stringify(v);
  if (needsFormulaGuard(s)) s = `'${s}`;
  return /[",\r\n']/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  return `\uFEFF${[header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}
