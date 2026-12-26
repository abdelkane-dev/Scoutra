import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { SOURCE_RIGHTS, canOutput } from '@scoutra/connectors';
import { projectProspect, type OutputEvidence } from '../src/output';

const SOURCES = [...Object.keys(SOURCE_RIGHTS), 'source_inconnue'];
const prospect = {
  id: 'p1',
  campaignId: null,
  kind: 'company',
  displayName: 'Atelier Exemple',
  countryCode: 'SN',
  city: 'Dakar',
  websiteDomain: 'atelier.example.sn',
  attributes: { category: 'bakery' },
  status: 'drafted',
  score: 70,
  stageKey: 'new',
  qualification: 'unqualified',
  ownerUserId: null,
  sourceCodes: [],
  channelDecisions: [{ channel: 'email', outcome: 'allow', conditions: {} }],
  deliveredAt: new Date('2026-12-01T00:00:00Z'),
  createdAt: new Date('2026-12-01T00:00:00Z'),
} as unknown as Parameters<typeof projectProspect>[0];
const contacts = [{ id: 'c1', channel: 'email', status: 'valid', value: () => 'SECRET@ex.sn' }];
const all = (source: string): OutputEvidence[] =>
  ['display_name', 'website_domain', 'contact.email', 'signals.no_website'].map((fieldPath) => ({
    fieldPath,
    sourceCode: source,
    contactId: fieldPath === 'contact.email' ? 'c1' : null,
  }));

describe('sortie selon les droits des sources', () => {
  it('source interdite : rien ne sort, ni par export ni par API', () => {
    for (const source of ['google_places', 'search_brave', 'source_inconnue'])
      for (const channel of ['export', 'api'] as const)
        expect(projectProspect(prospect, all(source), contacts, channel)).toBeNull();
  });

  it('OpenStreetMap : exportable avec attribution, jamais par l’API', () => {
    const e = projectProspect(prospect, all('osm_overpass'), contacts, 'export')!;
    expect(e.attributions.join()).toContain('ODbL');
    expect(projectProspect(prospect, all('osm_overpass'), contacts, 'api')).toBeNull();
  });

  it('aucune donnée interdite en sortie, quelle que soit la combinaison de sources', () => {
    const field = fc.constantFrom(
      'display_name',
      'website_domain',
      'contact.email',
      'signals.hiring',
    );
    fc.assert(
      fc.property(
        fc.array(fc.tuple(field, fc.constantFrom(...SOURCES)), { maxLength: 8 }),
        fc.constantFrom('export' as const, 'api' as const),
        (rows, channel) => {
          const evidence = rows.map(([fieldPath, sourceCode]) => ({
            fieldPath,
            sourceCode,
            contactId: fieldPath === 'contact.email' ? 'c1' : null,
          }));
          const out = projectProspect(prospect, evidence, contacts, channel);
          const ok = (f: string) =>
            evidence.some((e) => e.fieldPath === f && canOutput(e.sourceCode, channel));
          if (!out) return !ok('display_name');
          return (
            ok('display_name') &&
            (out.website === null || ok('website_domain')) &&
            (out.contacts.length === 0 || ok('contact.email')) &&
            out.sources.every((s) => canOutput(s, channel)) &&
            (out.category === null || evidence.every((e) => canOutput(e.sourceCode, channel)))
          );
        },
      ),
    );
  });

  it('un prospect non livré ou en opposition ne livre aucune coordonnée', () => {
    const undelivered = { ...prospect, deliveredAt: null };
    expect(projectProspect(undelivered, all('website'), contacts, 'api')!.contacts).toEqual([]);
    const suppressed = { ...prospect, status: 'suppressed' as const };
    expect(projectProspect(suppressed, all('website'), contacts, 'api')).toBeNull();
  });
});
