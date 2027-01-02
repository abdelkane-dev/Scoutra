/** Périodes mensuelles d'un engagement, toujours comptées depuis sa date de début. */

/** Ajoute `n` mois (UTC) ; un jour absent du mois d'arrivée est ramené à son dernier jour. */
export function addMonths(date: Date, n: number): Date {
  const out = new Date(date.getTime());
  const day = out.getUTCDate();
  out.setUTCDate(1);
  out.setUTCMonth(out.getUTCMonth() + n);
  const last = new Date(Date.UTC(out.getUTCFullYear(), out.getUTCMonth() + 1, 0)).getUTCDate();
  out.setUTCDate(Math.min(day, last));
  return out;
}

/** Nombre de mensualités nécessaires pour couvrir `start` → `end`. */
export function monthsCovering(start: Date, end: Date): number {
  let n = 0;
  while (addMonths(start, n) < end) n++;
  return n;
}

/**
 * Période mensuelle qui contient `at` (bornée à la fin d'engagement). Une interruption du
 * service ne crédite pas les mois déjà écoulés.
 */
export function cycleAt(start: Date, end: Date, at: Date): { start: Date; end: Date } {
  let k = 1;
  while (addMonths(start, k) <= at && addMonths(start, k) < end) k++;
  const cycleEnd = addMonths(start, k);
  return { start: addMonths(start, k - 1), end: cycleEnd < end ? cycleEnd : end };
}
