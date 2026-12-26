import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { csvCell, toCsv } from '../src/csv';

describe('export CSV : neutralisation des formules', () => {
  it('cellules dangereuses préfixées ; guillemets doublés', () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(csvCell('+33 1 23')).toBe(`"'+33 1 23"`);
    expect(csvCell('-2+3')).toBe(`"'-2+3"`);
    expect(csvCell('@SUM(A1)')).toBe(`"'@SUM(A1)"`);
    expect(csvCell('Société, SA')).toBe('"Société, SA"');
    expect(csvCell(null)).toBe('');
    expect(toCsv(['a'], [['x']])).toBe('﻿a\r\nx\r\n');
  });
  it('propriété : aucune cellule produite ne commence par un caractère de formule', () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        // Numéros E.164 et nombres négatifs : laissés tels quels (testés plus bas).
        fc.pre(!/^(\+\d{6,15}|-\d+(\.\d+)?)$/.test(s));
        const c = csvCell(s).replace(/^"/, '');
        expect(/^[=+\-@\t\r]/.test(c)).toBe(false);
      }),
    );
  });
});

describe('revue point 6 : numéros et nombres négatifs', () => {
  it('téléphone E.164 et nombre négatif simple non préfixés ; autres formules neutralisées', () => {
    expect(csvCell('+221771234567')).toBe('+221771234567');
    expect(csvCell('-42')).toBe('-42');
    expect(csvCell('-3.5')).toBe('-3.5');
    expect(csvCell('+33 1 23')).toBe(`"'+33 1 23"`);
    expect(csvCell('+1+1')).toBe(`"'+1+1"`);
    expect(csvCell('-2+3')).toBe(`"'-2+3"`);
    expect(csvCell('=1+1')).toBe(`"'=1+1"`);
    expect(csvCell('@a')).toBe(`"'@a"`);
    expect(csvCell('+1234567+cmd')).toBe(`"'+1234567+cmd"`);
  });
});
