import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { safeNext } from '../src/lib/safe-next';

describe('safeNext (redirection après connexion)', () => {
  it('garde les chemins internes', () => {
    expect(safeNext('/prospects?id=1#x')).toBe('/prospects?id=1#x');
    expect(safeNext('/settings/security', '/home')).toBe('/settings/security');
  });

  it.each([
    'https://evil.com',
    '//evil.com',
    '/\\evil.com',
    '/%09/evil.com',
    '/%0a/evil.com',
    '/\t/evil.com',
    '/%2F/evil.com',
    '/%5Cevil.com',
    'javascript:alert(1)',
    '',
    'prospects',
  ])('refuse %s', (input) => {
    expect(safeNext(input, '/home')).toBe('/home');
  });

  it("ne sort jamais de l'origine, quelle que soit l'entrée", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 200 }), (s) => {
        const out = safeNext(s, '/home');
        const url = new URL(out, 'https://app.example');
        return url.origin === 'https://app.example' && out.startsWith('/') && !out.startsWith('//');
      }),
    );
  });
});
