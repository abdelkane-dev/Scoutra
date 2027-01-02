import { isDisposableEmail, verificationLevel, type VerificationLevel } from '@scoutra/core';
import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';
import type { VerificationStatus } from '@scoutra/core';

const EMAIL_RE =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/i;
const WEBMAIL = new Set([
  'gmail.com',
  'yahoo.com',
  'yahoo.fr',
  'hotmail.com',
  'hotmail.fr',
  'outlook.com',
  'outlook.fr',
  'live.com',
  'icloud.com',
  'aol.com',
  'orange.fr',
  'free.fr',
  'gmx.com',
  'proton.me',
  'protonmail.com',
]);
const ROLE_LOCALS =
  /^(contact|info|infos|hello|bonjour|sales|ventes|commercial|admin|office|accueil|support|service|team|equipe|direction|secretariat|marketing|rh|hr|jobs|recrutement)$/i;

/** Adresse de fonction (contact@, info@…) plutôt que d'une personne. */
export const isRoleEmail = (email: string) => ROLE_LOCALS.test(email.split('@')[0] ?? '');

export interface EmailCheck {
  status: VerificationStatus;
  normalized: string;
  isRoleAddress: boolean;
  checks: {
    syntax: boolean;
    mx: boolean | null;
    smtp: string | null;
    disposable: boolean;
    webmail: boolean;
  };
}

export interface VerifyDeps {
  /** Résolution MX (dns.promises.resolveMx en production, simulée en test). */
  resolveMx(domain: string): Promise<string[]>;
  /** Reacher auto-hébergé si configuré (vérification SMTP), sinon absent. */
  reacher?(email: string): Promise<'safe' | 'invalid' | 'risky' | 'unknown' | 'catch_all'>;
}

/** Vérification d'email : syntaxe → jetable/webmail → MX → SMTP (Reacher, optionnel). */
export async function verifyEmail(raw: string, deps: VerifyDeps): Promise<EmailCheck> {
  const normalized = raw.trim().toLowerCase();
  const syntax = normalized.length <= 254 && EMAIL_RE.test(normalized);
  const [local = '', domain = ''] = normalized.split('@');
  const base = { normalized, isRoleAddress: ROLE_LOCALS.test(local) };
  const checks: EmailCheck['checks'] = {
    syntax,
    mx: null,
    smtp: null,
    disposable: !!domain && isDisposableEmail(normalized),
    webmail: WEBMAIL.has(domain),
  };
  if (!syntax) return { ...base, status: 'invalid', checks };
  if (checks.disposable) return { ...base, status: 'disposable', checks };
  try {
    checks.mx = (await deps.resolveMx(domain)).length > 0;
  } catch {
    checks.mx = false;
  }
  if (!checks.mx) return { ...base, status: 'invalid', checks };
  if (checks.webmail) return { ...base, status: 'webmail', checks };
  if (deps.reacher) {
    try {
      const r = await deps.reacher(normalized);
      checks.smtp = r;
      const map = {
        safe: 'valid',
        invalid: 'invalid',
        risky: 'risky',
        catch_all: 'accept_all',
        unknown: 'unknown',
      } as const;
      return { ...base, status: map[r], checks };
    } catch {
      checks.smtp = 'error';
    }
  }
  // MX valide sans test SMTP : non garanti.
  return { ...base, status: 'unknown', checks };
}

export interface PhoneCheck {
  valid: boolean;
  e164?: string;
  country?: string;
  type?: string;
}

/** Téléphone : format, pays, type (libphonenumber-js). */
export function verifyPhone(raw: string, defaultCountry: string): PhoneCheck {
  const p = parsePhoneNumberFromString(raw, defaultCountry as CountryCode);
  if (!p || !p.isValid()) return { valid: false };
  return { valid: true, e164: p.number, country: p.country, type: p.getType() };
}

const basicPhone = (v: string) => v.normalize('NFKC').replace(/[^\d+]/g, '');

/**
 * Forme de référence d'un numéro (stockage, empreinte, comparaison) : E.164 avec le pays de la
 * fiche pour un numéro national. Numéro illisible : chiffres tels quels.
 */
export function normalizePhone(raw: string, country?: string | null): string {
  const digits = basicPhone(raw).replace(/^00/, '+');
  const p = parsePhoneNumberFromString(digits, (country || undefined) as CountryCode | undefined);
  return p?.isPossible() ? p.number : digits;
}

/**
 * Toutes les écritures à comparer aux oppositions : E.164, forme nationale et chiffres bruts (des
 * oppositions enregistrées avant la normalisation portent l'une de ces formes).
 */
export function phoneForms(raw: string, country?: string | null): string[] {
  const e164 = normalizePhone(raw, country);
  const forms = [e164, basicPhone(raw), e164.replace(/^\+/, '')];
  const p = parsePhoneNumberFromString(e164);
  if (p) forms.push(basicPhone(p.formatNational()));
  return [...new Set(forms.filter(Boolean))];
}

export interface ContactCheck {
  channel: 'email' | 'phone';
  value: string;
  level: VerificationLevel;
}

/** Niveau de chaque coordonnée : email testé (MX, SMTP si disponible), téléphone au format. */
export async function checkContacts(
  found: { emails: readonly string[]; phones: readonly string[] },
  country: string | null | undefined,
  deps: VerifyDeps,
): Promise<ContactCheck[]> {
  const out: ContactCheck[] = [];
  for (const value of found.emails.slice(0, 5))
    out.push({
      channel: 'email',
      value,
      level: verificationLevel((await verifyEmail(value, deps)).status),
    });
  for (const value of found.phones.slice(0, 5))
    out.push({
      channel: 'phone',
      value,
      level: verifyPhone(value, country ?? '').valid ? 'verified' : 'unverified',
    });
  return out;
}
