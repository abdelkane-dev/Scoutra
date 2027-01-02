import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { addMonths, cycleAt, monthsCovering } from '../src';

const d = (s: string) => new Date(s);

describe('périodes mensuelles', () => {
  it('ramène un jour absent au dernier jour du mois, sans dériver ensuite', () => {
    const start = d('2027-01-31T00:00:00Z');
    expect(addMonths(start, 1).toISOString()).toBe('2027-02-28T00:00:00.000Z');
    expect(addMonths(start, 2).toISOString()).toBe('2027-03-31T00:00:00.000Z');
  });

  it('la période renvoyée contient la date, reste dans l’engagement et suit les mensualités', () => {
    const day = 86_400_000;
    fc.assert(
      fc.property(
        fc.date({ min: d('2026-01-01'), max: d('2030-01-01'), noInvalidDate: true }),
        fc.integer({ min: 1, max: 24 }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        (start, months, part) => {
          const end = addMonths(start, months);
          const at = new Date(start.getTime() + part * (end.getTime() - start.getTime() - day));
          const c = cycleAt(start, end, at);
          expect(c.start <= at && at < c.end && c.end <= end).toBe(true);
          expect(monthsCovering(start, end)).toBe(months);
        },
      ),
    );
  });
});
