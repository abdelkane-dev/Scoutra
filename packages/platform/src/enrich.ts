/**
 * Enrichissement d'une entreprise (unitaire ou en masse) : index d'abord (0,1 crédit), lecture
 * du site public sur demande (`deep`, 1 crédit si des coordonnées autorisées sont trouvées).
 * Rien trouvé : rien débité.
 */
import { checkContacts, type ContactCheck, type VerifyDeps } from '@scoutra/agents';
import { allowedChannels } from '@scoutra/compliance';
import {
  createHttpClient,
  indexMinConfidence,
  normalizeDomain,
  readWebsite,
  rightsFor,
  type WebsiteFacts,
} from '@scoutra/connectors';
import { isoCountrySchema, normalizeSearch } from '@scoutra/core';
import { placesByDomain, searchPlaces, withTenant, type Database } from '@scoutra/db';
import { z } from 'zod';
import { COSTS_MC } from './billing';
import { fullRecord, suppressionFor } from './index-service';
import { verifyDepsFrom } from './verify';

export const enrichInputSchema = z
  .object({
    domain: z.string().trim().min(3).max(253).optional(),
    name: z.string().trim().min(2).max(300).optional(),
    country: isoCountrySchema.optional(),
    city: z.string().trim().min(2).max(100).optional(),
    deep: z.boolean().default(false),
  })
  .strict()
  .refine((v) => v.domain || (v.name && v.country), {
    message: 'domain, ou name et country',
    path: ['domain'],
  });
export type EnrichInput = z.infer<typeof enrichInputSchema>;

export type SiteReader = (domain: string) => Promise<WebsiteFacts | null>;

export const readPublicSite: SiteReader = (domain) =>
  readWebsite(domain, {
    http: createHttpClient({}),
    key: () => undefined,
    config: {},
    now: () => new Date(),
  });

const defaultVerify = verifyDepsFrom(undefined);

export interface EnrichResult {
  matched: boolean;
  company: ReturnType<typeof fullRecord> | null;
  website: {
    domain: string;
    title: string | null;
    description: string | null;
    emails: string[];
    phones: string[];
    signals: string[];
    attribution: string | null;
    /** Statut de vérification de chaque coordonnée du site. */
    checks: ContactCheck[];
  } | null;
  /** Coût à débiter pour ce résultat, en millicrédits. */
  costMc: number;
}

export async function enrichCompany(
  db: Database,
  o: {
    orgId: string;
    senderCountry: string;
    hashKey: Buffer;
    readSite?: SiteReader;
    /** MX seul par défaut (rien n'est alors déclaré « vérifié » pour un email). */
    verify?: VerifyDeps;
  },
  input: EnrichInput,
): Promise<EnrichResult> {
  const domain = normalizeDomain(input.domain);
  const minConfidence = Math.round(indexMinConfidence() * 1000);
  let rows = domain
    ? (await placesByDomain(db, domain, input.country)).filter((p) => p.confidence >= minConfidence)
    : [];
  if (!rows.length && input.name && input.country)
    rows = await searchPlaces(
      db,
      {
        country: input.country,
        q: normalizeSearch(input.name),
        city: input.city ? normalizeSearch(input.city) : undefined,
        minConfidence,
      },
      { limit: 1 },
    );
  const place = rows[0];
  const target = domain ?? place?.websiteDomain ?? undefined;
  const site = input.deep && target ? await (o.readSite ?? readPublicSite)(target) : null;

  const sup = await withTenant(db, { orgId: o.orgId }, (tx) =>
    suppressionFor(tx, o.hashKey, [
      ...rows.slice(0, 1),
      ...(site ? [{ websiteDomain: site.domain, emails: site.emails, phones: site.phones }] : []),
    ]),
  );
  if ((target && sup.domain(target)) || (place && sup.domain(place.websiteDomain)))
    return { matched: false, company: null, website: null, costMc: 0 };

  const company = place ? fullRecord(place, o.senderCountry, sup) : null;
  const country = input.country ?? place?.countryCode;
  let website: EnrichResult['website'] = null;
  if (site?.reachable) {
    // Pays inconnu : le garde-fou ne peut pas décider, aucune coordonnée n'est rendue.
    const allowed = new Set(
      country
        ? allowedChannels(
            { recipientCountry: country, senderCountry: o.senderCountry, audience: 'business' },
            ['email', 'phone'],
          ).map((c) => c.channel)
        : [],
    );
    website = {
      domain: site.domain,
      title: site.title ?? null,
      description: site.description ?? null,
      emails: allowed.has('email') ? site.emails.filter((e) => !sup.contact('email', e)) : [],
      phones: allowed.has('phone') ? site.phones.filter((p) => !sup.contact('phone', p)) : [],
      signals: site.signals.map((s) => s.key),
      attribution: rightsFor('website').attribution,
      checks: [],
    };
    website.checks = await checkContacts(website, country, o.verify ?? defaultVerify);
  }
  // Plein tarif seulement pour une coordonnée vérifiée ; sinon tarif de la fiche d'index.
  const found = !!website?.checks.some((c) => c.level === 'verified');
  return {
    matched: !!company || !!website,
    company,
    website,
    costMc: found ? COSTS_MC.enrichedCompany : company ? COSTS_MC.indexRecord : 0,
  };
}
