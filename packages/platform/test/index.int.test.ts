import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import {
  indexCountries,
  placeChanges,
  placesByIds,
  schema,
  searchPlaces,
  unmergePlace,
  withTenant,
} from '@scoutra/db';
import { addSuppression } from '@scoutra/crm';
import { importPlaces } from '../../../apps/worker/src/index-import';
import { orgPlaceIndex } from '../../../apps/worker/src/campaign/place-index';
import { countIndex, previewIndex } from '../src';
import { handles, seedOrgAndOwner } from '../../db/test/helpers';

const info = inject('db');
const hashKey = Buffer.alloc(32, 7);

/** Échantillon SYNTHÉTIQUE (pays fictif d'usage : lignes marquées `sample`). */
const line = (i: number, o: Record<string, unknown> = {}) =>
  JSON.stringify({
    id: `syn-${i}`,
    names: { primary: i % 2 ? `Restaurant Démo ${i}` : `Garage Démo ${i}` },
    confidence: 0.5 + (i % 40) / 100,
    taxonomy: { primary: i % 2 ? 'restaurant' : 'automotive_repair' },
    addresses: [{ locality: i % 3 ? 'Ville Démo' : 'Autre Ville', country: 'GN' }],
    websites: i % 4 ? [`https://demo${i}.example.org`] : [],
    emails: [`contact${i}@demo${i}.example.org`],
    phones: [`+2246000000${String(i).padStart(2, '0')}`],
    sources: [{ dataset: 'synthetic', license: 'CC0-1.0' }],
    ...o,
  });

async function* lines(n: number) {
  for (let i = 0; i < n; i++) yield line(i);
  yield 'pas du json';
}

describe.skipIf(!info.available)('index de lieux : import, recherche, oppositions', () => {
  let h: ReturnType<typeof handles>;
  let O: { orgId: string; userId: string };

  beforeAll(async () => {
    h = handles(info);
    O = await seedOrgAndOwner(h.auth, 'index');
  });
  afterAll(async () => {
    await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  it('import idempotent avec couverture ; lecture seule pour l’application', async () => {
    const o = { country: 'GN', release: 'r1', origin: 'sample' as const };
    const report = await importPlaces(h.migrator.db, lines(60), o);
    expect(report).toMatchObject({ imported: 60, skipped: { invalid: 1 } });
    expect((await importPlaces(h.migrator.db, lines(60), o)).coverage.places).toBe(60);
    expect(await indexCountries(h.app.db)).toContain('GN');
    await expect(h.app.db.delete(schema.indexPlaces)).rejects.toThrow();
  });

  it('doublons rapprochés (traçables, défaisables), enseignes conservées, catégories écartées', async () => {
    const at = (id: string, name: string, lat: number, o: Record<string, unknown> = {}) =>
      line(0, {
        id,
        names: { primary: name },
        addresses: [{ locality: 'Bamako', country: 'ML' }],
        bbox: { xmin: -8, ymin: lat },
        websites: ['https://enseigne.example.org'],
        emails: [],
        phones: ['+22370000001'],
        confidence: 0.9,
        ...o,
      });
    const rows = [
      at('ml-1', 'Boulangerie du Fleuve', 12.65),
      at('ml-2', 'BOULANGERIE DU FLEUVE SARL', 12.6501, { confidence: 0.6 }),
      at('ml-3', 'Boulangerie du Fleuve', 12.7),
      at('ml-4', 'Distributeur', 12.65, { taxonomy: { primary: 'atm' } }),
    ];
    const source = async function* () {
      yield* rows;
    };
    const o = { country: 'ML', release: 'r1', origin: 'sample' as const };
    const report = await importPlaces(h.migrator.db, source(), o);
    expect(report).toMatchObject({ merged: 1, skipped: { excluded_category: 1 } });
    expect(report.coverage.places).toBe(2);
    const ids = async () =>
      (await searchPlaces(h.app.db, { country: 'ML' }, { limit: 10 })).map((r) => r.id).sort();
    expect(await ids()).toEqual(['ml-1', 'ml-3']);
    const [dup] = await placesByIds(h.app.db, ['ml-2']);
    expect(dup).toMatchObject({
      mergedInto: 'ml-1',
      mergeReasons: expect.arrayContaining(['phone']),
    });
    expect(await unmergePlace(h.migrator.db, 'ml-2')).toBe(true);
    await importPlaces(h.migrator.db, source(), o);
    expect(await ids()).toEqual(['ml-1', 'ml-2', 'ml-3']);
  });

  it('texte, métier, ville, filtres et curseur', async () => {
    expect((await countIndex(h.app.db, { country: 'GN', q: 'restaurants' })).total).toBe(30);
    expect((await countIndex(h.app.db, { country: 'GN', q: 'demo 7' })).total).toBe(1);
    expect((await countIndex(h.app.db, { country: 'GN', city: 'autre' })).total).toBe(20);
    expect((await countIndex(h.app.db, { country: 'GN', noWebsite: true })).total).toBe(15);
    // Jokers LIKE neutralisés.
    expect((await countIndex(h.app.db, { country: 'GN', q: '%%' })).total).toBe(60);
    const first = await searchPlaces(h.app.db, { country: 'GN' }, { limit: 25 });
    const last = first[24]!;
    const next = await searchPlaces(
      h.app.db,
      { country: 'GN' },
      { limit: 100, after: { confidence: last.confidence, id: last.id } },
    );
    expect(new Set([...first, ...next].map((r) => r.id)).size).toBe(60);
  });

  it('aperçu gratuit : coordonnées masquées, oppositions appliquées', async () => {
    await withTenant(h.app.db, O, (tx) =>
      addSuppression(
        tx,
        { ...O, hashKey, canManageDomains: true },
        { kind: 'domain', value: 'demo1.example.org', reason: 'opt_out' },
      ),
    );
    const out = await withTenant(h.app.db, O, (tx) =>
      previewIndex(h.app.db, tx, hashKey, { country: 'GN' }),
    );
    expect(out.items.length).toBeGreaterThan(0);
    const json = JSON.stringify(out);
    expect(json).not.toContain('@demo');
    expect(json).not.toMatch(/\+2246\d{6}/);
    expect(out.items.map((i) => i.website)).not.toContain('demo1.example.org');
  });

  it('une nouvelle recherche avance dans l’index au lieu de relire les mêmes fiches', async () => {
    const index = orgPlaceIndex(h.app.db, O.orgId);
    const first = await index.search({ country: 'GN', limit: 10 });
    await withTenant(h.app.db, O, (tx) =>
      tx.insert(schema.prospects).values(
        first.map((p) => ({
          organizationId: O.orgId,
          kind: 'company',
          prospectingModel: 'b2b',
          displayName: p.name,
          countryCode: 'GN',
          dedupeKey: p.websiteDomain ? `dom:${p.websiteDomain}` : `ext:overture:${p.id}`,
        })),
      ),
    );
    const second = await index.search({ country: 'GN', limit: 10 });
    expect(second).toHaveLength(10);
    expect(second.map((p) => p.id).filter((id) => first.some((f) => f.id === id))).toEqual([]);
  });
});

describe.skipIf(!info.available)('versions mensuelles : nouveaux et fermés', () => {
  let h: ReturnType<typeof handles>;
  beforeAll(() => {
    h = handles(info);
  });
  afterAll(async () => {
    await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  it('comparaison d’imports complets ; premier import sans « nouveau »', async () => {
    const at = (id: string, o: Record<string, unknown> = {}) =>
      line(1, {
        id,
        names: { primary: `Lieu ${id}` },
        addresses: [{ locality: 'Conakry', country: 'SL' }],
        phones: [],
        websites: [],
        emails: [],
        confidence: 0.9,
        ...o,
      });
    const run = async (release: string, rows: string[]) => {
      const source = async function* () {
        yield* rows;
      };
      return importPlaces(h.migrator.db, source(), { country: 'SL', release, origin: 'sample' });
    };
    expect(await run('2026-11', [at('sl-a'), at('sl-b')])).toMatchObject({ added: 0, closed: 0 });
    const next = await run('2026-12', [
      at('sl-a'),
      at('sl-b', { operating_status: 'permanently_closed' }),
      at('sl-c'),
    ]);
    expect(next).toMatchObject({ added: 1, closed: 1 });
    const changes = await placeChanges(h.app.db, ['sl-a', 'sl-b', 'sl-c']);
    expect([...changes].map(([id, c]) => `${id}:${c.change}`).sort()).toEqual([
      'sl-b:closed',
      'sl-c:new',
    ]);
    const org = await seedOrgAndOwner(h.auth, 'changes');
    const found = await orgPlaceIndex(h.app.db, org.orgId).search({ country: 'SL', limit: 10 });
    expect(found.filter((p) => p.newListing).map((p) => p.id)).toEqual(['sl-c']);
  });
});
