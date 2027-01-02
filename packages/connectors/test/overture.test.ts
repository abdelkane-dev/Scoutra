import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  applyExclusions,
  indexCategoriesFor,
  indexExclusionHash,
  parseOvertureRecord,
} from '../src';

// Échantillon SYNTHÉTIQUE à la forme d'Overture Places (aucune donnée réelle).
const record = {
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [-17.44, 14.69] },
  properties: {
    id: 'syn-0001',
    names: { primary: 'Boulangerie Démo' },
    confidence: 0.91,
    basic_category: 'bakery',
    taxonomy: { primary: 'bakery', hierarchy: ['food_and_drink', 'bakery'], alternates: null },
    addresses: [{ freeform: 'Rue 1', locality: 'Dakar', country: 'SN' }],
    websites: ['https://boulangerie.example.sn/', 'javascript:alert(1)'],
    emails: ['Contact@Boulangerie.example.sn', 'pas un email'],
    phones: ['+221338000000', '<script>'],
    socials: ['https://www.facebook.com/demo'],
    sources: [{ dataset: 'synthetic', license: 'CDLA-Permissive-2.0' }],
  },
};

describe('lecture d’un lieu Overture', () => {
  it('forme GeoJSON : champs filtrés et normalisés', () => {
    const r = parseOvertureRecord(record, { country: 'SN' });
    expect('place' in r && r.place).toMatchObject({
      id: 'syn-0001',
      nameSearch: 'boulangerie demo',
      category: 'bakery',
      categories: ['bakery', 'food_and_drink'],
      citySearch: 'dakar',
      websiteDomain: 'boulangerie.example.sn',
      websites: ['https://boulangerie.example.sn/'],
      emails: ['contact@boulangerie.example.sn'],
      phones: ['+221338000000'],
      confidence: 910,
      lat: 14.69,
      lon: -17.44,
      licenses: ['CDLA-Permissive-2.0'],
    });
  });

  it('écarte autre pays, sans nom, fermé, forme inconnue', () => {
    const p = record.properties;
    const skip = (props: object) =>
      parseOvertureRecord({ ...record, properties: { ...p, ...props } }, { country: 'SN' });
    expect(parseOvertureRecord(record, { country: 'CI' })).toEqual({ skip: 'other_country' });
    expect(skip({ names: null })).toEqual({ skip: 'no_name' });
    expect(skip({ operating_status: 'permanently_closed' })).toMatchObject({ skip: 'closed' });
    expect(parseOvertureRecord('x')).toEqual({ skip: 'invalid' });
  });

  it('ne lève jamais sur une entrée quelconque', () => {
    fc.assert(fc.property(fc.jsonValue(), (v) => void parseOvertureRecord(v)));
  });

  it('retraits demandés : adresse retirée ou fiche entière écartée', () => {
    const r = parseOvertureRecord(record);
    if (!('place' in r)) throw new Error('lecture');
    const byEmail = new Set([indexExclusionHash('contact@boulangerie.example.sn')]);
    expect(applyExclusions(r.place, byEmail)!.emails).toEqual([]);
    const byDomain = new Set([indexExclusionHash('boulangerie.example.sn')]);
    expect(applyExclusions(r.place, byDomain)).toBeNull();
  });

  it('métiers en français → catégories de l’index', () => {
    expect(indexCategoriesFor('Boulangeries')).toContain('bakery');
    expect(indexCategoriesFor('agences immobilières')).toContain('real_estate_service');
    expect(indexCategoriesFor('zzz')).toEqual([]);
  });
});
