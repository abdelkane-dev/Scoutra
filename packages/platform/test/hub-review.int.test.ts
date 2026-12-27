/** Non-régression de docs/securite/revue-hub.md (H1, M1 à M3, B1, B3 à B6), fournisseurs simulés. */
import { createHmac, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { addSuppression, subjectHash, type Actor } from '@scoutra/crm';
import { createKeyring, encryptSecret, keyedHash } from '@scoutra/crypto';
import { eq, schema, withTenant } from '@scoutra/db';
import { ROUTES } from '../src/api/routes';
import { dispatchDelivery } from '../src/dispatch';
import {
  catalog,
  connect,
  enrichProspect,
  execute,
  handleInbound,
  isOptOut,
  pushToOutreach,
  recordOptIn,
  runSync,
  sendWhatsApp,
  updateConnection,
  ADAPTERS,
  type Ctx,
  type HubDeps,
  type Transport,
} from '../src/hub';
import { normalizePhones } from '../src/normalize-phones';
import { handles, seedOrgAndOwner } from '../../db/test/helpers';

const info = inject('db');
const keyring = createKeyring(1, { 1: randomBytes(32).toString('base64') });
const hashKey = randomBytes(32);

describe.skipIf(!info.available)('revue de sécurité du hub', () => {
  let h: ReturnType<typeof handles>;
  let O: { orgId: string; userId: string };
  let actor: Actor;
  let deps: HubDeps;
  const calls: string[] = [];
  let rules: [string, number, unknown?][] = [];
  const transport: Transport = async (url, req) => {
    const line = `${req.method} ${url}`;
    calls.push(`${line} ${req.body ?? ''}`);
    const rule = rules.find(([match]) => line.includes(match));
    return { status: rule?.[1] ?? 200, headers: {}, json: rule?.[2] ?? {} };
  };
  const T = <R>(fn: Parameters<typeof withTenant<R>>[2]) => withTenant(h.app.db, O, fn);

  /** `legacy` : numéro stocké tel que collecté avant la normalisation. */
  async function seed(name: string, phone: string, o: { delivered?: boolean } = {}) {
    return T(async (tx) => {
      const [p] = await tx
        .insert(schema.prospects)
        .values({
          organizationId: O.orgId,
          kind: 'company',
          prospectingModel: 'b2b',
          displayName: name,
          countryCode: 'FR',
          websiteDomain: `${name.toLowerCase()}.example`,
          dedupeKey: `${name}-${O.orgId}`,
          deliveredAt: o.delivered === false ? null : new Date(),
          ownerUserId: O.userId,
          channelDecisions: [{ channel: 'email', outcome: 'allow' }],
        })
        .returning({ id: schema.prospects.id });
      const values = [
        ['email', `contact@${name.toLowerCase()}.example`],
        ['phone', phone],
      ] as const;
      const rows = await tx
        .insert(schema.contacts)
        .values(
          values.map(([channel, value]) => ({
            organizationId: O.orgId,
            prospectId: p!.id,
            channel,
            valueHash: keyedHash(value, hashKey, `contact:${channel}`),
            valueEncrypted: encryptSecret(
              value,
              { orgId: O.orgId, purpose: `contact:${channel}` },
              keyring,
            ),
          })),
        )
        .returning({ id: schema.contacts.id });
      await tx.insert(schema.evidence).values(
        ['display_name', 'website_domain', 'contact', 'contact'].map((fieldPath, i) => ({
          organizationId: O.orgId,
          prospectId: p!.id,
          contactId: i > 1 ? rows[i - 2]!.id : null,
          fieldPath,
          sourceCode: 'website',
          collectedAt: new Date(),
          legalBasis: 'legitimate_interest' as const,
          countryCode: 'FR',
        })),
      );
      return p!.id;
    });
  }

  async function drain() {
    const d = schema.eventDeliveries;
    for (const r of await T((tx) =>
      tx.select().from(d).where(eq(d.state, 'pending')).orderBy(d.eventId),
    ))
      await dispatchDelivery(h.app.db, { orgId: O.orgId, deliveryId: r.id, hub: deps });
  }

  const optIn = (prospectId: string) =>
    T((tx) =>
      recordOptIn(tx, actor, {
        prospectId,
        proof: 'Formulaire signé par Jeanne au salon',
        givenAt: new Date(Date.now() - 1000).toISOString(),
      }),
    );

  beforeAll(async () => {
    h = handles(info);
    O = await seedOrgAndOwner(h.auth, 'hubrev', 'FR');
    actor = { ...O, ownerOnly: null, canAssign: false };
    deps = { db: h.app.db, keyring, hashKey, baseUrl: 'https://app.test', env: {}, transport };
  });
  afterAll(async () => {
    if (h) await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  it('H1 : mots d’arrêt multilingues, sans confondre une réponse ordinaire', () => {
    for (const t of [
      'STOP',
      'Stop.',
      'arrêt',
      'ARRET',
      'Please stop',
      'unsubscribe',
      'Désabonnez-moi',
      'BAJA',
      'sair',
      'Ne me contactez plus',
      'توقف',
      '退订',
    ])
      expect(isOptOut(t), t).toBe(true);
    for (const t of ['Oui, avec plaisir', 'Quel est votre tarif ?', 'Nous sommes à l’arrêt de bus'])
      expect(isOptOut(t), t).toBe(false);
  });

  it('H1 : numéro national migré en E.164 puis « STOP » par bouton : plus aucun envoi', async () => {
    const id = await seed('National', '0612345678');
    expect(await normalizePhones(h.app.db, keyring, hashKey)).toMatchObject({ updated: 1 });
    expect(await normalizePhones(h.app.db, keyring, hashKey)).toBeNull();
    rules = [
      ['message_templates', 200, { data: [{ name: 'hello', language: 'fr', status: 'APPROVED' }] }],
    ];
    const { connection, inbound } = await connect(deps, O, {
      connector: 'whatsapp',
      credentials: {
        apiKey: 'meta-access-token-000000',
        appSecret: 'meta-app-secret-000000',
        verifyToken: 'verify-me-please',
      },
      config: { phoneNumberId: '123456', wabaId: '654321' },
    });
    await optIn(id);
    const send = {
      prospectId: id,
      template: 'hello',
      language: 'fr',
      parameters: [],
      confirm: true as const,
    };
    await sendWhatsApp(deps, actor, connection.id, send);
    expect(calls.at(-1)).toContain('"to":"33612345678"');

    const body = JSON.stringify({
      entry: [
        {
          changes: [
            { value: { messages: [{ id: 'b1', from: '33612345678', button: { text: 'Stop' } }] } },
          ],
        },
      ],
    });
    await handleInbound(deps, inbound!.url.split('/').at(-1)!, {
      method: 'POST',
      headers: {
        'x-hub-signature-256': `sha256=${createHmac('sha256', 'meta-app-secret-000000').update(body).digest('hex')}`,
      },
      query: {},
      body,
    });
    const phones = await T((tx) =>
      tx.select().from(schema.contacts).where(eq(schema.contacts.channel, 'phone')),
    );
    expect(phones).toHaveLength(0);
    const [o] = await T((tx) => tx.select().from(schema.messagingOptins));
    // B6 : la preuve (nominative) disparaît avec la coordonnée.
    expect(o).toMatchObject({ proof: '[effacé]' });
    expect(o!.revokedAt).not.toBeNull();
    // La forme nationale aussi est opposée : une nouvelle collecte reste bloquée.
    const national = subjectHash('phone', '0612345678', hashKey).hash;
    const blocked = await T((tx) =>
      tx
        .select()
        .from(schema.suppressionList)
        .where(eq(schema.suppressionList.valueHash, national)),
    );
    expect(blocked.length).toBe(1);
    await expect(
      sendWhatsApp(deps, actor, connection.id, { ...send, parameters: ['x'] }),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('B1 : ni consentement ni envoi pour une fiche non livrée', async () => {
    const id = await seed('Brouillon', '+33611111111', { delivered: false });
    await expect(optIn(id)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('M1 : une opposition retire la personne de l’outil de campagne, sans adresse en clair', async () => {
    const id = await seed('Retrait', '+33622222222');
    rules = [];
    const { connection } = await connect(deps, O, {
      connector: 'lemlist',
      credentials: { apiKey: 'lemlist-key' },
      config: { campaignId: 'camp1' },
    });
    await pushToOutreach(deps, actor, connection.id, {
      prospectIds: [id],
      confirm: true,
      consentConfirmed: false,
    });
    calls.length = 0;
    await T((tx) =>
      addSuppression(
        tx,
        { ...O, hashKey, canManageDomains: true },
        { kind: 'email', value: 'contact@retrait.example', reason: 'opt_out' },
      ),
    );
    const events = await T((tx) => tx.select().from(schema.domainEvents));
    expect(JSON.stringify(events)).not.toContain('retrait.example');
    await drain();
    expect(calls.join('\n')).toContain('unsubscribes/contact%40retrait.example');
    expect(calls.join('\n')).toContain('DELETE https://api.lemlist.com/api/campaigns/camp1/leads/');
    expect(
      await T((tx) =>
        tx.select().from(schema.recordLinks).where(eq(schema.recordLinks.prospectId, id)),
      ),
    ).toHaveLength(0);
    const d = await T((tx) => tx.select().from(schema.eventDeliveries));
    expect(d.filter((x) => x.secret !== null)).toHaveLength(0);
    const runs = await T((tx) => tx.select().from(schema.syncRuns));
    expect(runs.filter((r) => r.kind === 'suppress')).toMatchObject([{ status: 'success' }]);
  });

  it('M2 : un réglage changé pendant une exécution n’est pas réécrit', async () => {
    rules = [];
    const { connection } = await connect(deps, O, {
      connector: 'airtable',
      credentials: { apiKey: 'airtable-key' },
      config: { baseId: 'appAAAAAAAAAAAAAA', table: 'T', overwrite: true },
    });
    const [before] = await T((tx) =>
      tx.select().from(schema.connections).where(eq(schema.connections.id, connection.id)),
    );
    await execute(deps, before!, async (ctx) => {
      await updateConnection(deps, O, connection.id, {
        baseId: 'appAAAAAAAAAAAAAA',
        table: 'T',
        overwrite: false,
      });
      ctx.config.spreadsheetId = 'ajout';
    });
    const [after] = await T((tx) =>
      tx.select().from(schema.connections).where(eq(schema.connections.id, connection.id)),
    );
    expect(after!.config).toMatchObject({ overwrite: false, spreadsheetId: 'ajout' });
  });

  it('M3 : overwrite désactivé = aucune écriture sur une fiche existante', async () => {
    const written: string[] = [];
    const ctx = (config: Record<string, unknown>): Ctx => ({
      auth: { apiKey: 'k-us21', accessToken: 't' },
      config,
      http: async (url, req = {}) => {
        if ((req.method ?? 'GET') !== 'GET') written.push(`${req.method} ${url}`);
        return {
          status: 200,
          json: url.includes('/values/A:A') ? { values: [['Scoutra ID'], ['autre'], ['p1']] } : {},
        };
      },
    });
    const item = {
      record: { prospectId: 'p1', name: 'A', country: 'FR', url: 'u', email: 'a@b.example' },
      fields: { Name: 'A' },
      externalId: 'rec1',
      overwrite: false,
    };
    for (const [id, config] of [
      ['google_sheets', { spreadsheetId: 'sheet-000000' }],
      ['airtable', { baseId: 'appX', table: 'T' }],
      ['notion', { databaseId: 'd' }],
    ] as const)
      expect((await ADAPTERS[id]!.push!(ctx(config), item)).action, id).toBe('skipped');
    expect(written).toEqual([]);
    // Ligne retrouvée par identifiant (3e), pas par une position mémorisée.
    await ADAPTERS.google_sheets!.push!(ctx({ spreadsheetId: 'sheet-000000' }), {
      ...item,
      externalId: '2',
      overwrite: true,
    });
    expect(written[0]).toContain('/values/A3:B3');
    written.length = 0;
    await ADAPTERS.mailchimp!.push!(ctx({ listId: 'l' }), item);
    expect(written).toEqual([expect.stringMatching(/^POST .*\/lists\/l\/members$/)]);
  });

  it('B3 : sans integration:manage, ni réglages ni santé', async () => {
    const view = await T((tx) => catalog(deps, tx));
    const shown = view.items.flatMap((i) => (i.connection ? [i.connection] : []));
    expect(shown.length).toBeGreaterThan(0);
    expect(JSON.stringify(shown)).not.toContain('appAAAAAAAAAAAAAA');
  });

  it('B4 : une personne du CRM n’est pas liée à une entreprise par son domaine', async () => {
    const id = await seed('Domaine', '+33633333333');
    const { connection } = await connect(deps, O, {
      connector: 'brevo_crm',
      credentials: { apiKey: 'brevo-key-000' },
      config: {},
    });
    rules = [['v3/contacts?', 200, { contacts: [{ id: 9, email: 'jean@domaine.example' }] }]];
    const [run] = await T((tx) =>
      tx
        .insert(schema.syncRuns)
        .values({ organizationId: O.orgId, connectionId: connection.id, kind: 'pull' })
        .returning(),
    );
    await runSync(deps, O.orgId, { runId: run!.id, kind: 'pull' });
    expect(
      await T((tx) =>
        tx.select().from(schema.recordLinks).where(eq(schema.recordLinks.prospectId, id)),
      ),
    ).toHaveLength(0);
    // Enrichissement d’une fiche : le numéro reçu est stocké en E.164.
    rules = [['organizations/enrich', 200, { organization: { phone: '01 44 55 66 77' } }]];
    const apollo = await connect(deps, O, {
      connector: 'apollo',
      credentials: { apiKey: 'apollo-key-000' },
      config: {},
    });
    await enrichProspect(deps, actor, apollo.connection.id, { prospectId: id });
    const hash = subjectHash('phone', '+33144556677', hashKey).hash;
    expect(
      await T((tx) => tx.select().from(schema.contacts).where(eq(schema.contacts.valueHash, hash))),
    ).toHaveLength(1);
  });

  it('B5 : curseur opaque, événements stabilisés avant d’être servis', async () => {
    const route = ROUTES.find((r) => r.method === 'GET' && r.path === '/events')!;
    const call = (after?: string) =>
      route.handler({
        deps: { db: h.app.db, hashKey },
        caller: { ...O, scopes: ['prospects:read'] },
        query: { after, limit: 100 },
      } as never) as Promise<{ data: { items: { id: unknown }[]; nextAfter: string | null } }>;
    // Trop récents : rien encore.
    expect((await call()).data.items).toHaveLength(0);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 5 * 60_000 });
    try {
      const first = await call();
      expect(first.data.items.length).toBeGreaterThan(0);
      expect(typeof first.data.items[0]!.id).toBe('string');
      expect(first.data.nextAfter).toMatch(/^[A-Za-z0-9_-]{30,}$/);
      expect((await call(first.data.nextAfter!)).data.items).toHaveLength(0);
      await expect(call('123')).rejects.toMatchObject({ code: 'invalid_input' });
    } finally {
      vi.useRealTimers();
    }
  });
});
