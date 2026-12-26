/**
 * Hub de connecteurs avec des fournisseurs simulés : connexion, secrets chiffrés, envoi
 * dédoublonné par le bus, lecture, OAuth, garde-fous d'envoi, webhooks entrants.
 */
import { createHmac, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { emitEvent, subjectHash, type Actor } from '@scoutra/crm';
import { createKeyring, encryptSecret } from '@scoutra/crypto';
import { and, eq, schema, withTenant } from '@scoutra/db';
import { dispatchDelivery } from '../src/dispatch';
import {
  MANIFESTS,
  ADAPTERS,
  catalog,
  connect,
  disconnect,
  enrichProspect,
  finishConnectorOAuth,
  handleInbound,
  hookUrl,
  listFailures,
  listSyncRuns,
  parseConfig,
  pushToOutreach,
  readHookToken,
  recordOptIn,
  replayFailure,
  runSync,
  sendWhatsApp,
  startConnectorOAuth,
  testConnection,
  updateConnection,
  type HubDeps,
  type Transport,
} from '../src/hub';
import { handles, seedOrgAndOwner } from '../../db/test/helpers';

const info = inject('db');
const keyring = createKeyring(1, { 1: randomBytes(32).toString('base64') });
const hashKey = randomBytes(32);

interface Call {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string;
}

describe.skipIf(!info.available)('hub de connecteurs (fournisseurs simulés)', () => {
  let h: ReturnType<typeof handles>;
  let O: { orgId: string; userId: string };
  let actor: Actor;
  let deps: HubDeps;
  let prospectId: string;
  const calls: Call[] = [];
  /** Réponses simulées : première règle dont le motif est contenu dans « MÉTHODE URL ». */
  let rules: [string, number, unknown?][] = [];
  const transport: Transport = async (url, req) => {
    calls.push({ method: req.method, url, headers: req.headers, body: req.body ?? '' });
    const rule = rules.find(([match]) => `${req.method} ${url}`.includes(match));
    return { status: rule?.[1] ?? 200, headers: {}, json: rule?.[2] ?? {} };
  };
  const T = <R>(fn: Parameters<typeof withTenant<R>>[2]) => withTenant(h.app.db, O, fn);

  const contact = (channel: 'email' | 'phone', value: string) => {
    const s = subjectHash(channel, value, hashKey);
    return {
      channel,
      valueHash: s.hash,
      valueEncrypted: encryptSecret(
        s.normalized,
        { orgId: O.orgId, purpose: `contact:${channel}` },
        keyring,
      ),
    };
  };

  async function seedProspect(name: string, extra: Record<string, unknown> = {}) {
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
          deliveredAt: new Date(),
          ownerUserId: O.userId,
          channelDecisions: [
            { channel: 'email', outcome: 'allow' },
            { channel: 'phone', outcome: 'allow' },
          ],
          ...extra,
        })
        .returning({ id: schema.prospects.id });
      const rows = await tx
        .insert(schema.contacts)
        .values(
          [
            contact('email', `contact@${name.toLowerCase()}.example`),
            contact('phone', name === 'Acme' ? '+33612345678' : '+33698765432'),
          ].map((c) => ({ organizationId: O.orgId, prospectId: p!.id, ...c })),
        )
        .returning({ id: schema.contacts.id });
      const evidence = (fieldPath: string, contactId: string | null = null) => ({
        organizationId: O.orgId,
        prospectId: p!.id,
        contactId,
        fieldPath,
        sourceCode: 'website',
        collectedAt: new Date(),
        legalBasis: 'legitimate_interest' as const,
        countryCode: 'FR',
      });
      await tx
        .insert(schema.evidence)
        .values([
          evidence('display_name'),
          evidence('website_domain'),
          ...rows.map((r) => evidence('contact', r.id)),
        ]);
      return p!.id;
    });
  }

  /** Traite les livraisons en attente de l'organisation, dans l'ordre. */
  async function drain() {
    const d = schema.eventDeliveries;
    const rows = await T((tx) =>
      tx.select().from(d).where(eq(d.state, 'pending')).orderBy(d.eventId),
    );
    const out = [];
    for (const r of rows)
      out.push(await dispatchDelivery(h.app.db, { orgId: O.orgId, deliveryId: r.id, hub: deps }));
    return out;
  }

  beforeAll(async () => {
    h = handles(info);
    O = await seedOrgAndOwner(h.auth, 'hub', 'FR');
    actor = { ...O, ownerOnly: null, canAssign: false };
    deps = {
      db: h.app.db,
      keyring,
      hashKey,
      baseUrl: 'https://app.example.test',
      env: { HUBSPOT_CLIENT_ID: 'client-id', HUBSPOT_CLIENT_SECRET: 'client-secret-value' },
      transport,
    };
    prospectId = await seedProspect('Acme');
  });
  afterAll(async () => {
    if (h) await Promise.all([h.app.close(), h.auth.close(), h.migrator.close()]);
  });

  it('chaque connecteur non « API publique » a un adaptateur et des hôtes épinglés', () => {
    for (const m of MANIFESTS) {
      if (m.auth === 'public_api') continue;
      expect(ADAPTERS[m.id], m.id).toBeDefined();
      if (m.id !== 'calcom') expect(m.hosts.length, m.id).toBeGreaterThan(0);
    }
    expect(() => parseConfig('airtable', { baseId: '../x', table: 'a' })).toThrow();
    expect(() => parseConfig('slack', { unknown: 1 })).toThrow();
  });

  it('refus du fournisseur : rien n’est enregistré ; secret chiffré et jamais renvoyé', async () => {
    const input = { connector: 'brevo_crm', credentials: { apiKey: 'key-secret-123' }, config: {} };
    rules = [['/v3/account', 401]];
    await expect(connect(deps, O, input)).rejects.toMatchObject({ code: 'invalid_input' });
    rules = [];
    const { connection } = await connect(deps, O, { ...input, config: { autoPush: true } });
    expect(connection).toMatchObject({ status: 'connected', events: ['prospect.delivered'] });
    const stored = await T((tx) => tx.select().from(schema.connections));
    expect(JSON.stringify(stored)).not.toContain('key-secret-123');
    const view = await T((tx) => catalog(deps, tx));
    expect(JSON.stringify(view)).not.toContain('key-secret-123');
    expect(view.excluded.map((x) => x.id)).toContain('linkedin');
  });

  it('événement livré : envoi une seule fois, lien et journal', async () => {
    calls.length = 0;
    rules = [
      ['GET https://api.brevo.com/v3/contacts/', 404],
      ['POST https://api.brevo.com/v3/contacts', 201, { id: 42 }],
    ];
    await T((tx) => emitEvent(tx, O.orgId, 'prospect.delivered', { prospectId }));
    expect(await drain()).toEqual(['done']);
    expect(calls.map((c) => c.method)).toEqual(['GET', 'POST']);
    await T((tx) => emitEvent(tx, O.orgId, 'prospect.delivered', { prospectId }));
    await drain();
    expect(calls).toHaveLength(2);
    const [link] = await T((tx) => tx.select().from(schema.recordLinks));
    expect(link).toMatchObject({ prospectId, externalId: '42' });
    const [conn] = await T((tx) => tx.select().from(schema.connections));
    const runs = await T((tx) => listSyncRuns(tx, conn!.id));
    expect(runs.map((r) => [r.created, r.skipped])).toContainEqual([1, 0]);
    expect(JSON.stringify(runs)).not.toContain('acme.example');
  });

  it('panne : file des échecs, rejouable ; jeton refusé : connexion expirée', async () => {
    const [conn] = await T((tx) => tx.select().from(schema.connections));
    await updateConnection(deps, O, conn!.id, { autoPush: true, syncActivity: true });
    rules = [['crm/notes', 401]];
    await T((tx) => emitEvent(tx, O.orgId, 'message.replied', { prospectId }));
    expect(await drain()).toEqual(['retry']);
    const [after] = await T((tx) => tx.select().from(schema.connections));
    expect(after!.status).toBe('expired');
    const d = schema.eventDeliveries;
    await T((tx) =>
      tx
        .update(d)
        .set({ nextAttemptAt: new Date(0) })
        .where(eq(d.state, 'pending')),
    );
    expect(await drain()).toEqual(['dead']);
    const failures = await T(listFailures);
    expect(failures).toMatchObject([{ event: 'message.replied', errorCode: 'connection_expired' }]);

    rules = [];
    await T((tx) => replayFailure(tx, O, failures[0]!.id));
    expect(await testConnection(deps, O, conn!.id)).toEqual({ ok: true });
    expect(await drain()).toEqual(['done']);
    expect(await T(listFailures)).toHaveLength(0);
    await disconnect(deps, O, conn!.id);
    expect(await T((tx) => tx.select().from(schema.recordLinks))).toHaveLength(0);
  });

  it('OAuth : état à usage unique, PKCE, puis lecture des contacts existants', async () => {
    const { url } = await startConnectorOAuth(deps, O, 'hubspot');
    const u = new URL(url);
    expect(u.searchParams.get('redirect_uri')).toBe(
      'https://app.example.test/api/oauth/connectors/callback',
    );
    expect(u.searchParams.get('code_challenge_method')).toBe('S256');
    const state = u.searchParams.get('state')!;
    rules = [
      ['oauth/v1/token', 200, { access_token: 'at', refresh_token: 'rt', expires_in: 1800 }],
    ];
    const other = await seedOrgAndOwner(h.auth, 'hub-intrus', 'FR');
    await expect(finishConnectorOAuth(deps, other, { code: 'c', state })).rejects.toMatchObject({
      code: 'invalid_input',
    });
    const conn = await finishConnectorOAuth(deps, O, { code: 'c', state });
    await expect(finishConnectorOAuth(deps, O, { code: 'c', state })).rejects.toMatchObject({
      code: 'invalid_input',
    });

    rules = [
      [
        'GET https://api.hubapi.com/crm/v3/objects/contacts',
        200,
        { results: [{ id: '900', properties: { email: 'CONTACT@acme.example' } }] },
      ],
    ];
    const runId = await T(async (tx) => {
      const [r] = await tx
        .insert(schema.syncRuns)
        .values({ organizationId: O.orgId, connectionId: conn.id, kind: 'pull' })
        .returning();
      return r!.id;
    });
    await runSync(deps, O.orgId, { runId, kind: 'pull' });
    const [link] = await T((tx) => tx.select().from(schema.recordLinks));
    expect(link).toMatchObject({ externalId: '900', contentHash: null });
    // Déjà dans le CRM du client : ni doublon ni écrasement.
    calls.length = 0;
    const push = await T(async (tx) => {
      const [r] = await tx
        .insert(schema.syncRuns)
        .values({ organizationId: O.orgId, connectionId: conn.id, kind: 'push' })
        .returning();
      return r!.id;
    });
    await runSync(deps, O.orgId, { runId: push, kind: 'push', prospectIds: [prospectId] });
    expect(calls.filter((c) => c.method !== 'GET')).toHaveLength(0);
  });

  it('outil de campagne : manuel, garde-fou avant envoi', async () => {
    const { connection } = await connect(deps, O, {
      connector: 'instantly',
      credentials: { apiKey: 'instantly-key' },
      config: { campaignId: 'camp1' },
    });
    expect(connection.events).toEqual([]);
    const blocked = await seedProspect('Bloque', {
      channelDecisions: [{ channel: 'email', outcome: 'deny' }],
    });
    calls.length = 0;
    rules = [];
    const r = await pushToOutreach(deps, actor, connection.id, {
      prospectIds: [prospectId, blocked],
      confirm: true,
      consentConfirmed: false,
    });
    expect(r).toMatchObject({ created: 1, skipped: 1 });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body).toContain('contact@acme.example');
  });

  it('WhatsApp : opt-in obligatoire, modèle approuvé, « STOP » retire le consentement', async () => {
    rules = [
      ['message_templates', 200, { data: [{ name: 'hello', language: 'fr', status: 'APPROVED' }] }],
      ['/messages', 200, { messages: [{ id: 'wamid.1' }] }],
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
    const send = {
      prospectId,
      template: 'hello',
      language: 'fr',
      parameters: [],
      confirm: true as const,
    };
    await expect(sendWhatsApp(deps, actor, connection.id, send)).rejects.toMatchObject({
      message: 'no_optin',
    });
    await T((tx) =>
      recordOptIn(tx, actor, {
        prospectId,
        proof: 'Formulaire signé au salon',
        givenAt: new Date(Date.now() - 1000).toISOString(),
      }),
    );
    await expect(
      sendWhatsApp(deps, actor, connection.id, { ...send, template: 'autre' }),
    ).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(sendWhatsApp(deps, actor, connection.id, send)).resolves.toMatchObject({
      sent: true,
    });
    await expect(sendWhatsApp(deps, actor, connection.id, send)).rejects.toMatchObject({
      code: 'conflict',
    });

    const token = inbound!.url.split('/').at(-1)!;
    expect(
      await handleInbound(deps, token, {
        method: 'GET',
        headers: {},
        query: {
          'hub.mode': 'subscribe',
          'hub.verify_token': 'verify-me-please',
          'hub.challenge': '7',
        },
        body: '',
      }),
    ).toEqual({ status: 200, text: '7' });
    const body = JSON.stringify({
      entry: [
        {
          changes: [
            { value: { messages: [{ id: 'm1', from: '33612345678', text: { body: 'STOP' } }] } },
          ],
        },
      ],
    });
    const post = (signature: string) =>
      handleInbound(deps, token, {
        method: 'POST',
        headers: { 'x-hub-signature-256': signature },
        query: {},
        body,
      });
    expect((await post('sha256=00')).status).toBe(401);
    const good = `sha256=${createHmac('sha256', 'meta-app-secret-000000').update(body).digest('hex')}`;
    expect((await post(good)).status).toBe(200);
    const [optin] = await T((tx) => tx.select().from(schema.messagingOptins));
    expect(optin!.revokedAt).not.toBeNull();
    await expect(
      sendWhatsApp(deps, actor, connection.id, { ...send, parameters: ['x'] }),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('rendez-vous Cal.com : étape « Rendez-vous », une fois, avec notification', async () => {
    const other = await seedProspect('Globex');
    const { connection, inbound } = await connect(deps, O, {
      connector: 'calcom',
      credentials: {},
      config: {},
    });
    const token = inbound!.url.split('/').at(-1)!;
    expect(readHookToken(hashKey, `${token}x`)).toBeNull();
    expect(hookUrl(deps, O.orgId, connection.id)).toBe(inbound!.url);
    const body = JSON.stringify({
      triggerEvent: 'BOOKING_CREATED',
      payload: { uid: 'b1', attendees: [{ email: 'contact@globex.example' }] },
    });
    const post = () =>
      handleInbound(deps, token, {
        method: 'POST',
        headers: {
          'x-cal-signature-256': createHmac('sha256', inbound!.secret!).update(body).digest('hex'),
        },
        query: {},
        body,
      });
    expect((await post()).status).toBe(200);
    expect((await post()).status).toBe(200);
    const [p] = await T((tx) =>
      tx.select().from(schema.prospects).where(eq(schema.prospects.id, other)),
    );
    expect(p!.stageKey).toBe('meeting');
    const e = schema.domainEvents;
    const booked = await T((tx) =>
      tx
        .select()
        .from(e)
        .where(and(eq(e.type, 'meeting.booked'), eq(e.subjectId, other))),
    );
    expect(booked).toHaveLength(1);
    await drain();
    const notes = await T((tx) => tx.select().from(schema.notifications));
    expect(notes.map((n) => n.title)).toContain('Rendez-vous pris par un prospect');
  });

  it('enrichissement : adresses génériques seulement, jamais redistribuées', async () => {
    const { connection } = await connect(deps, O, {
      connector: 'hunter',
      credentials: { apiKey: 'hunter-key-000' },
      config: {},
    });
    rules = [
      [
        'domain-search',
        200,
        {
          data: {
            emails: [
              { value: 'sales@acme.example', type: 'generic' },
              { value: 'jean.dupont@acme.example', type: 'personal' },
            ],
          },
        },
      ],
    ];
    expect(await enrichProspect(deps, actor, connection.id, { prospectId })).toEqual({
      contactsAdded: 1,
      attributes: {},
    });
    const ev = await T((tx) =>
      tx.select().from(schema.evidence).where(eq(schema.evidence.sourceCode, 'hunter')),
    );
    expect(ev).toHaveLength(1);
  });
});
