/** Non-régression : aucune copie d'une coordonnée ou d'un nom ne survit à une opposition. */
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import {
  addSuppression,
  createRequest,
  eraseProspects,
  processRequest,
  subjectHash,
} from '@scoutra/crm';
import { createKeyring, decryptSecret, encryptSecret, type EncryptedSecret } from '@scoutra/crypto';
import { eq, schema, scrubQueryError, withTenant } from '@scoutra/db';
import { dispatchDelivery } from '../src/dispatch';
import { runBulkBatch } from '../src/bulk';
import { applyOptOut } from '../src/mail';
import type { HubDeps } from '../src/hub';
import { handles, seedOrgAndOwner } from '../../db/test/helpers';

const info = inject('db');
const keyring = createKeyring(1, { 1: randomBytes(32).toString('base64') });
const hashKey = randomBytes(32);

describe.skipIf(!info.available)('purge des copies après opposition ou effacement', () => {
  let h: ReturnType<typeof handles>;
  let O: { orgId: string; userId: string };
  let deps: HubDeps;
  const T = <R>(fn: Parameters<typeof withTenant<R>>[2]) => withTenant(h.app.db, O, fn);
  const seal = (value: string, purpose: string) =>
    encryptSecret(value, { orgId: O.orgId, purpose }, keyring);

  async function drain() {
    const d = schema.eventDeliveries;
    for (const r of await T((tx) => tx.select().from(d).where(eq(d.state, 'pending'))))
      await dispatchDelivery(h.app.db, { orgId: O.orgId, deliveryId: r.id, hub: deps });
  }

  async function prospect(name: string, kind: string) {
    const [p] = await T((tx) =>
      tx
        .insert(schema.prospects)
        .values({
          organizationId: O.orgId,
          kind,
          prospectingModel: 'b2b',
          displayName: name,
          countryCode: 'FR',
          dedupeKey: `${name}-${O.orgId}`,
          deliveredAt: new Date(),
          ownerUserId: O.userId,
        })
        .returning({ id: schema.prospects.id }),
    );
    return p!.id;
  }

  beforeAll(async () => {
    h = handles(info);
    O = await seedOrgAndOwner(h.auth, 'purge', 'FR');
    deps = {
      db: h.app.db,
      keyring,
      hashKey,
      baseUrl: 'https://app.test',
      env: {},
      transport: async () => ({ status: 200, headers: {}, json: {} }),
    };
  });
  afterAll(async () => {
    if (h) await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  it('cellules et traitements en masse nettoyés, y compris sans fiche correspondante', async () => {
    const other = await prospect('Boulangerie Martin', 'company');
    const { tableId, rowId, columns } = await T(async (tx) => {
      const [table] = await tx
        .insert(schema.dataTables)
        .values({ organizationId: O.orgId, name: 't', source: { type: 'prospects' } })
        .returning({ id: schema.dataTables.id });
      const cols = await tx
        .insert(schema.tableColumns)
        .values(
          [0, 1].map((position) => ({
            organizationId: O.orgId,
            tableId: table!.id,
            name: `c${position}`,
            kind: 'cascade',
            position,
          })),
        )
        .returning({ id: schema.tableColumns.id });
      const [row] = await tx
        .insert(schema.tableRows)
        .values({ organizationId: O.orgId, tableId: table!.id, prospectId: other, position: 0 })
        .returning({ id: schema.tableRows.id });
      await tx.insert(schema.tableCells).values(
        ['paul@cible.example', 'autre@garde.example'].map((v, i) => ({
          organizationId: O.orgId,
          rowId: row!.id,
          columnId: cols[i]!.id,
          state: 'done',
          value: seal(v, 'table_cell'),
        })),
      );
      return { tableId: table!.id, rowId: row!.id, columns: cols.map((c) => c.id) };
    });
    const jobId = await T(async (tx) => {
      const [job] = await tx
        .insert(schema.bulkJobs)
        .values({ organizationId: O.orgId, total: 2 })
        .returning({ id: schema.bulkJobs.id });
      const company = {
        name: 'Cible',
        website: 'garde.example',
        emails: ['paul@cible.example', 'autre@garde.example'],
        phones: [],
      };
      await tx.insert(schema.bulkItems).values([
        {
          organizationId: O.orgId,
          jobId: job!.id,
          position: 0,
          input: { domain: 'garde.example' },
          status: 'done',
          result: seal(JSON.stringify({ company, website: null }), 'bulk_result'),
        },
        {
          organizationId: O.orgId,
          jobId: job!.id,
          position: 1,
          input: { name: 'Jeanne Dupont', country: 'FR' },
        },
      ]);
      return job!.id;
    });

    await T((tx) =>
      addSuppression(
        tx,
        { ...O, hashKey, canManageDomains: true },
        { kind: 'email', value: 'paul@cible.example', reason: 'opt_out' },
      ),
    );
    await T(async (tx) => {
      const r = await createRequest(
        tx,
        { orgId: O.orgId, hashKey },
        { type: 'erasure', kind: 'name', value: 'Jeanne Dupont' },
      );
      await processRequest(tx, { ...O, hashKey }, r.id);
    });
    await drain();

    const cells = await T((tx) =>
      tx.select().from(schema.tableCells).where(eq(schema.tableCells.rowId, rowId)),
    );
    expect(cells.map((c) => c.columnId)).toEqual([columns[1]]);
    expect(tableId).toBeTruthy();
    const items = await T((tx) =>
      tx
        .select()
        .from(schema.bulkItems)
        .where(eq(schema.bulkItems.jobId, jobId))
        .orderBy(schema.bulkItems.position),
    );
    const result = decryptSecret(
      items[0]!.result as EncryptedSecret,
      { orgId: O.orgId, purpose: 'bulk_result' },
      keyring,
    );
    expect(result).not.toContain('paul@cible.example');
    expect(result).toContain('autre@garde.example');
    expect(items[1]!.input).toEqual({ redacted: true });
  });

  it('effacement d’une personne : notifications, vues enregistrées et cellules', async () => {
    const id = await prospect('Awa Traoré', 'person');
    await T(async (tx) => {
      await tx.insert(schema.tasks).values({
        organizationId: O.orgId,
        prospectId: id,
        assigneeUserId: O.userId,
        title: 'Appeler madame Traoré',
      });
      await tx.insert(schema.notifications).values(
        ['Tâche échue : Appeler madame Traoré', 'Relance de Awa Traoré'].map((title) => ({
          organizationId: O.orgId,
          userId: O.userId,
          title,
        })),
      );
      await tx.insert(schema.savedViews).values({
        organizationId: O.orgId,
        userId: O.userId,
        name: 'v',
        filters: { q: 'traoré', countries: ['FR'] },
      });
    });
    await T(async (tx) => {
      const r = await createRequest(
        tx,
        { orgId: O.orgId, hashKey },
        { type: 'erasure', kind: 'prospect', value: id },
      );
      await processRequest(tx, { ...O, hashKey }, r.id);
    });
    const notes = await T((tx) => tx.select().from(schema.notifications));
    expect(notes.map((n) => n.title).join()).not.toContain('Traoré');
    const [view] = await T((tx) => tx.select().from(schema.savedViews));
    expect(view!.filters).toEqual({ countries: ['FR'] });
  });

  it('une erreur de requête ne recopie pas ses paramètres', async () => {
    const insert = () =>
      T((tx) =>
        tx.insert(schema.savedViews).values({
          organizationId: O.orgId,
          userId: O.userId,
          name: 'Nom Très Personnel'.repeat(20),
        }),
      );
    const err = await insert().then(
      () => null,
      (e: Error) => e,
    );
    expect(err).toBeTruthy();
    expect(`${err!.message}\n${err!.stack}`).not.toContain('Personnel');
    expect(scrubQueryError('x')).toBe('x');
  });

  const pending = () =>
    T((tx) =>
      tx.select().from(schema.eventDeliveries).where(eq(schema.eventDeliveries.state, 'pending')),
    );

  it('M1 : effacer une fiche demande son retrait aux outils connectés', async () => {
    const id = await prospect('Retrait SARL', 'company');
    const connectionId = await T(async (tx) => {
      const [c] = await tx
        .insert(schema.connections)
        .values({ organizationId: O.orgId, connector: 'hubspot', auth: {} })
        .returning({ id: schema.connections.id });
      await tx.insert(schema.recordLinks).values({
        organizationId: O.orgId,
        connectionId: c!.id,
        prospectId: id,
        externalId: '42',
      });
      return c!.id;
    });
    await T((tx) => eraseProspects(tx, { ...O, hashKey }, [id]));
    const sent = (await pending()).filter((d) => d.consumer === `connector:${connectionId}`);
    expect(sent).toHaveLength(1);
    await T((tx) => tx.delete(schema.connections));
    await drain();
  });

  it('M3 : lien de désinscription rejoué sans effet ; demandes en attente fusionnées', async () => {
    await drain();
    const hash = (v: string) => subjectHash('email', v, hashKey).hash;
    const out = (v: string) => applyOptOut(h.app.db, { orgId: O.orgId, valueHash: hash(v) });
    await out('un@rejeu.example');
    await out('deux@rejeu.example');
    expect((await pending()).filter((d) => d.consumer === 'purge')).toHaveLength(1);
    await drain();
    await out('un@rejeu.example');
    expect(await pending()).toHaveLength(0);
  });

  it('texte libre : coordonnées opposées et noms effacés masqués', async () => {
    const other = await prospect('Garage Leroy', 'company');
    const gone = await prospect('Marie Koné', 'person');
    await T(async (tx) => {
      await tx.insert(schema.tasks).values({
        organizationId: O.orgId,
        prospectId: other,
        title: 'Voir marie koné et Mariette, écrire à secret@cible.example',
      });
      await tx.insert(schema.prospectActivities).values({
        organizationId: O.orgId,
        prospectId: other,
        type: 'note',
        payload: { text: 'Numéro : +33 6 98 76 54 32 (Marie Koné)' },
      });
      await tx.insert(schema.savedViews).values({
        organizationId: O.orgId,
        userId: O.userId,
        name: 'mar',
        filters: { q: 'mar' },
      });
    });
    await T((tx) => eraseProspects(tx, { ...O, hashKey }, [gone]));
    for (const [kind, value] of [
      ['email', 'secret@cible.example'],
      ['phone', '+33698765432'],
    ] as const)
      await T((tx) =>
        addSuppression(
          tx,
          { ...O, hashKey, canManageDomains: true },
          { kind, value, reason: 'opt_out' },
        ),
      );
    await drain();
    await drain();
    const [task] = await T((tx) =>
      tx.select().from(schema.tasks).where(eq(schema.tasks.prospectId, other)),
    );
    expect(task!.title).toBe('Voir ••• et Mariette, écrire à •••');
    const [note] = await T((tx) =>
      tx
        .select()
        .from(schema.prospectActivities)
        .where(eq(schema.prospectActivities.prospectId, other)),
    );
    expect(note!.payload).toEqual({ text: 'Numéro : ••• (•••)' });
    const views = await T((tx) => tx.select().from(schema.savedViews));
    expect(views.some((v) => (v.filters as { q?: string }).q === 'mar')).toBe(true);
  });

  it('effacement pendant un traitement en masse : le résultat n’est pas écrit', async () => {
    const jobId = await T(async (tx) => {
      const [job] = await tx
        .insert(schema.bulkJobs)
        .values({ organizationId: O.orgId, total: 1 })
        .returning({ id: schema.bulkJobs.id });
      await tx.insert(schema.bulkItems).values({
        organizationId: O.orgId,
        jobId: job!.id,
        position: 0,
        input: { name: 'Karim Benali', domain: 'course.example', country: 'FR', deep: true },
      });
      return job!.id;
    });
    await runBulkBatch(
      {
        db: h.app.db,
        mode: 'license',
        keyring,
        hashKey,
        readSite: async (domain) => {
          await T(async (tx) => {
            const r = await createRequest(
              tx,
              { orgId: O.orgId, hashKey },
              { type: 'erasure', kind: 'name', value: 'Karim Benali' },
            );
            await processRequest(tx, { ...O, hashKey }, r.id);
          });
          await drain();
          return {
            domain,
            reachable: true,
            emails: ['k@course.example'],
            phones: [],
            signals: [],
          } as never;
        },
      },
      O.orgId,
      jobId,
    );
    const [item] = await T((tx) =>
      tx.select().from(schema.bulkItems).where(eq(schema.bulkItems.jobId, jobId)),
    );
    expect(item).toMatchObject({ status: 'not_found', result: null, input: { redacted: true } });
  });

  it('une purge abandonnée alerte les administrateurs ; un résultat illisible ne bloque pas', async () => {
    await T(async (tx) => {
      const [job] = await tx
        .insert(schema.bulkJobs)
        .values({ organizationId: O.orgId, total: 1 })
        .returning({ id: schema.bulkJobs.id });
      await tx.insert(schema.bulkItems).values({
        organizationId: O.orgId,
        jobId: job!.id,
        position: 0,
        input: {},
        status: 'done',
        result: { illisible: true },
      });
      await addSuppression(
        tx,
        { ...O, hashKey, canManageDomains: true },
        { kind: 'email', value: 'x@abandon.example', reason: 'opt_out' },
      );
    });
    await drain();
    expect(await pending()).toHaveLength(0);
    await T((tx) =>
      addSuppression(
        tx,
        { ...O, hashKey, canManageDomains: true },
        { kind: 'email', value: 'y@abandon.example', reason: 'opt_out' },
      ),
    );
    const [delivery] = await pending();
    await T((tx) =>
      tx
        .update(schema.eventDeliveries)
        .set({ attempts: 20 })
        .where(eq(schema.eventDeliveries.id, delivery!.id)),
    );
    // Sans dépendances du hub, le consommateur est inconnu : abandon définitif.
    expect(await dispatchDelivery(h.app.db, { orgId: O.orgId, deliveryId: delivery!.id })).toBe(
      'dead',
    );
    const notes = await T((tx) => tx.select().from(schema.notifications));
    expect(notes.some((n) => n.title.startsWith('Effacement à terminer'))).toBe(true);
  });
});
