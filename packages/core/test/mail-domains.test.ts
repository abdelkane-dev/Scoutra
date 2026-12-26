import { describe, expect, it } from 'vitest';
import {
  domainChain,
  emailDomain,
  isFreeMailDomain,
  normalizeDomainName,
  isDisposableEmail,
} from '../src';

describe('domaines (oppositions)', () => {
  it('normalise : minuscules, sans www., sans schéma ni chemin', () => {
    expect(normalizeDomainName('  HTTPS://WWW.Exemple.COM/page?x=1 ')).toBe('exemple.com');
    expect(normalizeDomainName('exemple.com.')).toBe('exemple.com');
    expect(normalizeDomainName('pas un domaine')).toBeUndefined();
    expect(emailDomain('Jean@Mail.Exemple.com')).toBe('mail.exemple.com');
    expect(emailDomain('sans-arobase')).toBeUndefined();
  });
  it('chaîne domaine + parents, jamais le TLD seul', () => {
    expect(domainChain('a.b.exemple.com')).toEqual([
      'a.b.exemple.com',
      'b.exemple.com',
      'exemple.com',
    ]);
  });
  it('messageries grand public refusées, pas les entreprises', () => {
    for (const d of [
      'gmail.com',
      'Yahoo.fr',
      'yahoo.co.uk',
      'outlook.com',
      'outlook.sn',
      'hotmail.fr',
      'hotmail.co.uk',
      'icloud.com',
      'proton.me',
      'gmx.de',
      'gmx.net',
      'live.com',
      'aol.com',
      'mail.yahoo.com',
    ])
      expect(isFreeMailDomain(d), d).toBe(true);
    for (const d of ['exemple.com', 'hotmail.exemple.com', 'monlive.com', 'gmail.exemple.fr'])
      expect(isFreeMailDomain(d), d).toBe(false);
  });
});

describe('adresses jetables', () => {
  it('domaine et sous-domaines', () => {
    expect(isDisposableEmail('a@yopmail.com')).toBe(true);
    expect(isDisposableEmail('a@x.mailinator.com')).toBe(true);
    expect(isDisposableEmail('a@gmail.com')).toBe(false);
  });
});
