/**
 * Noms de domaine pour les oppositions : normalisation unique (minuscules, sans « www. »,
 * sans point final), domaine d'une adresse email, chaîne domaine + parents, et détection des
 * messageries grand public (une opposition par domaine ne doit jamais viser gmail.com & co :
 * elle supprimerait les contacts de tiers).
 */
export function normalizeDomainName(input: string | undefined | null): string | undefined {
  if (!input) return undefined;
  let s = input.trim().toLowerCase();
  if (!s) return undefined;
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').split(/[/?#]/)[0]!;
  s = s
    .replace(/^[^@]*@/, '')
    .replace(/:\d+$/, '')
    .replace(/\.$/, '')
    .replace(/^www\./, '');
  if (s.length > 253 || !/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(s)) return undefined;
  return s;
}

/** Domaine normalisé d'une adresse email (undefined si l'adresse n'en a pas). */
export function emailDomain(email: string | undefined | null): string | undefined {
  if (!email) return undefined;
  const at = email.lastIndexOf('@');
  return at < 0 ? undefined : normalizeDomainName(email.slice(at + 1));
}

/** `a.b.example.com` → [`a.b.example.com`, `b.example.com`, `example.com`] (jamais le TLD seul). */
export function domainChain(domain: string): string[] {
  const labels = domain.split('.');
  const out: string[] = [];
  for (let i = 0; i <= labels.length - 2; i++) out.push(labels.slice(i).join('.'));
  return out;
}

const FREE_MAIL_EXACT = new Set([
  'gmail.com',
  'googlemail.com',
  'ymail.com',
  'rocketmail.com',
  'msn.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'proton.me',
  'protonmail.com',
  'protonmail.ch',
  'pm.me',
  'aol.com',
  'aim.com',
  'mail.com',
  'zohomail.com',
  'tutanota.com',
  'tuta.io',
  'fastmail.com',
  'web.de',
  't-online.de',
  'orange.fr',
  'wanadoo.fr',
  'free.fr',
  'sfr.fr',
  'laposte.net',
  'qq.com',
  '163.com',
  '126.com',
  'mail.ru',
]);
/** Marques déclinées par pays (yahoo.fr, hotmail.co.uk, gmx.de, outlook.sn…). */
const FREE_MAIL_BRANDS = new Set(['yahoo', 'hotmail', 'outlook', 'live', 'gmx', 'yandex']);
const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'ac']);

export function isFreeMailDomain(domain: string): boolean {
  const d = normalizeDomainName(domain);
  if (!d) return false;
  const labels = d.split('.');
  for (const c of domainChain(d)) if (FREE_MAIL_EXACT.has(c)) return true;
  const n = labels.length;
  const reg = SECOND_LEVEL.has(labels[n - 2]!) && n >= 3 ? labels[n - 3]! : labels[n - 2]!;
  return FREE_MAIL_BRANDS.has(reg);
}

/** Messageries jetables courantes : refusées à l'inscription et non retenues comme contact. */
export const DISPOSABLE_DOMAINS: ReadonlySet<string> = new Set(
  (
    '10minutemail.com 10minutemail.net 20minutemail.com 33mail.com anonaddy.me burnermail.io ' +
    'deadaddress.com discard.email discardmail.com dispostable.com dropmail.me emailfake.com ' +
    'emailondeck.com fakeinbox.com fakemail.net getairmail.com getnada.com guerrillamail.biz ' +
    'guerrillamail.com guerrillamail.net guerrillamail.org guerrillamailblock.com inboxbear.com ' +
    'inboxkitten.com jetable.org mail-temp.com mail.tm mailcatch.com maildrop.cc mailinator.com ' +
    'mailinator.net mailnesia.com mailpoof.com mailsac.com mintemail.com mohmal.com moakt.com ' +
    'mytemp.email nada.email sharklasers.com spam4.me spambox.us spamgourmet.com temp-mail.io ' +
    'temp-mail.org tempail.com tempinbox.com tempmail.com tempmail.dev tempmail.net ' +
    'tempmailo.com tempr.email throwawaymail.com tmail.ws tmpmail.net tmpmail.org trash-mail.com ' +
    'trashmail.com trashmail.de trashmail.net wegwerfmail.de yopmail.com yopmail.fr yopmail.net'
  ).split(' '),
);

/** Vrai pour une adresse dont le domaine (ou un parent) est jetable. */
export function isDisposableEmail(email: string): boolean {
  const d = emailDomain(email);
  return !!d && domainChain(d).some((x) => DISPOSABLE_DOMAINS.has(x));
}

const PUBLIC_SECOND_LEVEL = new Set([...SECOND_LEVEL, 'gov', 'gouv', 'edu', 'or']);

/** `a.acme.co.uk` → `acme.co.uk` (heuristique sans liste des suffixes publics). */
export function registrableDomain(domain: string): string {
  const labels = domain.split('.');
  const n = labels.length;
  const keep = n >= 3 && PUBLIC_SECOND_LEVEL.has(labels[n - 2]!) ? 3 : 2;
  return labels.slice(-keep).join('.');
}

/**
 * Forme canonique d'une adresse pour l'éligibilité à l'essai (revue B13) : minuscules, alias
 * `+…` retiré ; points ignorés et `googlemail.com` ramené à `gmail.com` chez Google. Ne sert
 * JAMAIS à envoyer un message ni à identifier un compte. La migration 0030 applique la même
 * règle en SQL : les modifier ensemble.
 */
export function normalizeTrialEmail(email: string): { email: string; domain: string } | undefined {
  const s = email.trim().toLowerCase();
  const at = s.lastIndexOf('@');
  let domain = s.slice(at + 1).replace(/\.$/, '');
  let local = s.slice(0, Math.max(at, 0)).split('+')[0]!;
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    domain = 'gmail.com';
    local = local.replaceAll('.', '');
  }
  return local && domain ? { email: `${local}@${domain}`, domain } : undefined;
}
