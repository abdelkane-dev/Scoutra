/**
 * Refus des mots de passe compromis (ASVS niveau 2, audit M5) : liste locale toujours appliquée
 * (installations hors ligne) puis, si activé, Have I Been Pwned par k-anonymat (seuls les 5
 * premiers caractères de l'empreinte SHA-1 sortent). Service injoignable : la liste locale reste.
 */
import { createHash } from 'node:crypto';
import { safeFetch } from '@scoutra/core';

export type PasswordCheck = (password: string, email?: string) => Promise<boolean>;

const COMMON = new Set([
  '123456789012',
  '1234567890123',
  '123456123456',
  'password1234',
  'password12345',
  'passwordpassword',
  'motdepasse123',
  'motdepasse1234',
  'motdepassemotdepasse',
  'azertyuiop123',
  'azerty123456',
  'qwerty123456',
  'qwertyuiop123',
  'qwertyuiopasdf',
  'iloveyou1234',
  'welcome12345',
  'bienvenue123',
  'admin1234567',
  'administrateur1',
  'changeme1234',
  'letmein123456',
  'soleil123456',
]);

/** Motifs évidents, sans appel réseau. */
export function isObviousPassword(password: string, email?: string): boolean {
  const p = password.toLowerCase();
  const local = email?.split('@')[0]?.toLowerCase();
  return (
    COMMON.has(p) ||
    p.includes('scoutra') ||
    new Set(p).size < 5 ||
    (!!local && local.length >= 4 && p.includes(local) && p.length - local.length < 6)
  );
}

export type RangeFetcher = (prefix: string) => Promise<string>;

const hibpRange: RangeFetcher = async (prefix) => {
  const res = await safeFetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
    headers: { 'add-padding': 'true' },
    timeoutMs: 3000,
    totalTimeoutMs: 4000,
    maxBytes: 200_000,
  });
  if (res.status !== 200) throw new Error('hibp indisponible');
  return res.body.toString('utf8');
};

export function createPasswordCheck(o: { hibp: boolean; fetcher?: RangeFetcher }): PasswordCheck {
  return async (password, email) => {
    if (isObviousPassword(password, email)) return true;
    if (!o.hibp) return false;
    const sha = createHash('sha1').update(password).digest('hex').toUpperCase();
    try {
      const body = await (o.fetcher ?? hibpRange)(sha.slice(0, 5));
      const suffix = sha.slice(5);
      return body.split('\n').some((line) => {
        const [s, count] = line.trim().split(':');
        return s === suffix && Number(count) > 0;
      });
    } catch {
      console.warn('[auth] vérification des mots de passe compromis indisponible');
      return false;
    }
  };
}
