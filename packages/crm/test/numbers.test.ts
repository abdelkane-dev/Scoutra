import { describe, expect, it } from 'vitest';
import { sumToNumber } from '../src/numbers';

describe('revue point 1 : somme des valeurs du pipeline', () => {
  it('une somme au-delà de 2^31 (renvoyée en texte par bigint) reste exacte', () => {
    expect(sumToNumber('4294967294')).toBe(4_294_967_294);
    expect(sumToNumber('0')).toBe(0);
    expect(sumToNumber(null)).toBe(0);
    expect(sumToNumber('99999999999999999999')).toBe(Number.MAX_SAFE_INTEGER);
  });
});
