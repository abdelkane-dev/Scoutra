import { normalizeSearch } from '@scoutra/core';
import { indexCategoriesFor } from '../categories';
import { rightsFor } from '../rights';
import type { RawCandidate, SourceConnector } from '../types';
import { ConnectorError } from '../types';
import { entityQueries } from '../util';

/** Index Scoutra (Overture Maps) : source locale, gratuite, prioritaire et redistribuable. */
export const scoutraIndexConnector: SourceConnector = {
  manifest: {
    code: 'scoutra_index',
    name: { fr: 'Index Scoutra (Overture Maps)', en: 'Scoutra Index (Overture Maps)' },
    version: '1',
    role: 'search',
    prospectKinds: ['company', 'nonprofit'],
    models: 'all',
    countries: 'WORLD',
    legalStatus: 'open_data',
    defaultLegalBasis: 'legitimate_interest',
    dataLicense: 'CDLA-Permissive-2.0 / Apache-2.0 / CC0-1.0',
    costMicroUsdPerRequest: 0,
    costTier: 'free',
    requiresKey: null,
    rateLimit: { perSecond: 50 },
    availableIn: ['saas', 'license'],
    signals: ['no_website'],
    legalNotes:
      'Overture Maps Places : licences permissives, attribution affichée. Coordonnées publiées par les établissements ; oppositions et effacements appliqués.',
  },
  buildQueries(spec) {
    return entityQueries(spec, 'WORLD', { maxKeywords: 4, maxPlaces: 6, limit: 100 });
  },
  async search(q, ctx, spec) {
    if (!ctx.index) throw new ConnectorError('scoutra_index', 'unavailable', false);
    const categories = indexCategoriesFor(q.text);
    const found = await ctx.index.search({
      country: q.country,
      city: q.city ? normalizeSearch(q.city) : undefined,
      ...(categories.length ? { categories } : { q: normalizeSearch(q.text) }),
      noWebsite: spec?.signals.some((s) => s.key === 'no_website' && s.required) || undefined,
      limit: q.limit,
    });
    const candidates: RawCandidate[] = found.map((p) => ({
      sourceCode: 'scoutra_index',
      externalId: `overture:${p.id}`,
      kind: 'company',
      displayName: p.name,
      countryCode: p.countryCode as RawCandidate['countryCode'],
      city: p.city ?? q.city,
      address: p.address ?? undefined,
      lat: p.lat ?? undefined,
      lon: p.lon ?? undefined,
      websiteDomain: p.websiteDomain ?? undefined,
      phones: p.phones,
      emails: p.emails,
      category: p.category ?? undefined,
      signals: [
        ...(p.websiteDomain ? [] : [{ key: 'no_website' as const }]),
        ...(p.newListing ? [{ key: 'new_listing' as const }] : []),
      ],
      attributes: {
        confidence: p.confidence / 1000,
        license: p.licenses.join(', '),
        lat: p.lat ?? null,
        lon: p.lon ?? null,
      },
      legalBasis: 'legitimate_interest',
      dataLicense: p.licenses.join(', ') || (rightsFor('scoutra_index').attribution ?? undefined),
    }));
    return { candidates, billableRequests: 0 };
  },
};
