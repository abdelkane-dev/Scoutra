import { describe, expect, it } from 'vitest';
import { normalizeTrialEmail, registrableDomain } from '../src/mail-domains';

describe('adresse normalisée pour l’essai (B13)', () => {
  it.each([
    ['Awa+essai2@Acme.SN', 'awa@acme.sn'],
    ['a.w.a+x@gmail.com', 'awa@gmail.com'],
    ['A.Wa@googlemail.com', 'awa@gmail.com'],
    [' awa.diop@acme.sn. ', 'awa.diop@acme.sn'],
  ])('%s → %s', (input, expected) => {
    expect(normalizeTrialEmail(input)?.email).toBe(expected);
  });
  it('refuse une adresse sans partie locale ou sans domaine', () => {
    for (const bad of ['+x@acme.sn', 'acme.sn', 'awa@', '']) {
      expect(normalizeTrialEmail(bad)).toBeUndefined();
    }
  });
  it('domaine enregistrable', () => {
    expect(registrableDomain('mail.acme.sn')).toBe('acme.sn');
    expect(registrableDomain('x.y.acme.co.uk')).toBe('acme.co.uk');
    expect(registrableDomain('sante.gouv.sn')).toBe('sante.gouv.sn');
  });
});
