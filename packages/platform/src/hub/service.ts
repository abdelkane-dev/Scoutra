/** Gestion des connexions : catalogue, connexion, réglages, essai, déconnexion, journal. */
import { randomBytes } from 'node:crypto';
import type { WEBHOOK_EVENTS } from '@scoutra/crm';
import { AppError } from '@scoutra/core';
import { decryptSecret, encryptSecret, sha256Hex, type EncryptedSecret } from '@scoutra/crypto';
import {
  and,
  desc,
  eq,
  gte,
  lt,
  schema,
  withTenant,
  writeAudit,
  type Transaction,
} from '@scoutra/db';
import { z } from 'zod';
import { newState, newVerifier } from '../mail-provider';
import { subscribeCalendly, unsubscribeCalendly } from './adapters/inbound';
import {
  connectionOr404,
  connectorOf,
  contextFor,
  execute,
  openAuth,
  sealAuth,
  type Connection,
  type HubDeps,
  type Who,
} from './core';
import { OUTREACH, hookUrl } from './inbound';
import { EXCLUDED_CONNECTORS, MANIFESTS } from './manifests';
import {
  authorizeUrl,
  connectorRedirectUri,
  exchangeOAuthCode,
  oauthApp,
  oauthConfigured,
  revokeOAuth,
} from './oauth';
import { SOURCE_FIELDS, type Auth, type Manifest } from './types';

/** Événements qu'un salon de discussion peut suivre. */
export const NOTICE_EVENTS = [
  'prospect.delivered',
  'meeting.booked',
  'message.replied',
  'signal.detected',
  'mission.run_completed',
  'campaign.completed',
  'credits.low',
] as const satisfies readonly (typeof WEBHOOK_EVENTS)[number][];
const ACTIVITY_EVENTS = ['prospect.stage_changed', 'meeting.booked', 'message.replied'];

const commonConfig = z
  .object({
    /** Champ de l'outil → champ Scoutra. */
    mapping: z
      .record(z.string().trim().min(1).max(100), z.enum(SOURCE_FIELDS))
      .refine((m) => Object.keys(m).length <= 30, 'trop de colonnes'),
    /** Autorise à modifier une fiche déjà présente chez le client. */
    overwrite: z.boolean(),
    /** Envoi automatique des prospects livrés (CRM et tableurs seulement). */
    autoPush: z.boolean(),
    syncActivity: z.boolean(),
    events: z.array(z.enum(NOTICE_EVENTS)).max(NOTICE_EVENTS.length),
  })
  .partial();
const COMMON_KEYS = Object.keys(commonConfig.shape);

/** Valide les réglages : communs + propres au connecteur ; toute autre clé est refusée. */
export function parseConfig(connector: string, input: Record<string, unknown>) {
  const { adapter } = connectorOf(connector);
  const common: Record<string, unknown> = {};
  const own: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) (COMMON_KEYS.includes(k) ? common : own)[k] = v;
  const a = commonConfig.strict().safeParse(common);
  const b = (adapter.config ?? z.object({}).strict()).safeParse(own);
  if (!a.success || !b.success)
    throw new AppError(
      'invalid_input',
      'réglages',
      [...(a.error?.issues ?? []), ...(b.error?.issues ?? [])].map((i) => ({
        path: `config.${i.path.join('.')}`,
        code: i.code,
      })),
    );
  return { ...(b.data as Record<string, unknown>), ...a.data };
}

export function subscribedEvents(m: Manifest, config: Record<string, unknown>): string[] {
  if (m.capabilities.includes('notify'))
    return (
      (config.events as string[] | undefined) ?? [
        'prospect.delivered',
        'meeting.booked',
        'message.replied',
      ]
    );
  const events: string[] = [];
  // Les outils de campagne ne reçoivent rien sans geste de l'utilisateur.
  if (m.category === 'crm' || m.category === 'data') {
    if (config.autoPush === true) events.push('prospect.delivered');
    if (config.syncActivity === true && m.capabilities.includes('sync_activity'))
      events.push(...ACTIVITY_EVENTS);
  }
  return events;
}

export const connectionView = (c: Connection) => ({
  id: c.id,
  connector: c.connector,
  status: c.status,
  config: c.config,
  events: c.events,
  health: {
    lastSuccessAt: c.lastSuccessAt,
    lastErrorAt: c.lastErrorAt,
    lastErrorCode: c.lastErrorCode,
    failures: c.failures,
    pausedUntil: c.openUntil && c.openUntil > new Date() ? c.openUntil : null,
  },
  createdAt: c.createdAt,
});

/** Catalogue et état des connexions (aucun secret). */
export async function catalog(deps: Pick<HubDeps, 'env'>, tx: Transaction, manage = false) {
  /** Sans `integration:manage` : ni réglages (identifiants de comptes) ni santé (même forme). */
  const view = (c: Connection) =>
    manage
      ? connectionView(c)
      : {
          ...connectionView(c),
          config: {},
          health: {
            lastSuccessAt: null,
            lastErrorAt: null,
            lastErrorCode: null,
            failures: 0,
            pausedUntil: null,
          },
        };
  const rows = await tx.select().from(schema.connections);
  return {
    items: MANIFESTS.map((m) => {
      const c = rows.find((r) => r.connector === m.id);
      return {
        id: m.id,
        name: m.name,
        category: m.category,
        auth: m.auth,
        capabilities: m.capabilities,
        scopes: m.oauth?.scopes ?? [],
        dataRights: m.dataRights,
        countries: m.countries,
        rateLimitPerMinute: m.rateLimit,
        docs: m.docs,
        defaultMapping: m.mapping ?? null,
        configured: m.oauth ? oauthConfigured(deps.env, m) : true,
        connection: c ? view(c) : null,
      };
    }),
    excluded: EXCLUDED_CONNECTORS,
    noticeEvents: NOTICE_EVENTS,
  };
}

const audit = (tx: Transaction, o: Who, action: string, id: string, connector: string) =>
  writeAudit(tx, {
    orgId: o.orgId,
    actorType: 'user',
    actorUserId: o.userId,
    action: `connection.${action}`,
    targetType: 'connection',
    targetId: id,
    metadata: { connector },
  });

async function save(
  deps: HubDeps,
  o: Who,
  m: Manifest,
  auth: Auth,
  config: Record<string, unknown>,
): Promise<Connection> {
  const t = schema.connections;
  const values = {
    auth: sealAuth(deps, o.orgId, m.id, auth),
    config,
    events: subscribedEvents(m, config),
    status: 'connected',
    failures: 0,
    openUntil: null,
    lastErrorCode: null,
    updatedAt: new Date(),
  };
  return withTenant(deps.db, o, async (tx) => {
    const [row] = await tx
      .insert(t)
      .values({ organizationId: o.orgId, connector: m.id, createdBy: o.userId, ...values })
      .onConflictDoUpdate({ target: [t.organizationId, t.connector], set: values })
      .returning();
    await audit(tx, o, 'connected', row!.id, m.id);
    return row!;
  });
}

export const connectInputSchema = z
  .object({
    connector: z.string().max(40),
    credentials: z.record(z.string().max(40), z.string().max(1000)).default({}),
    config: z.record(z.string().max(40), z.unknown()).default({}),
  })
  .strict();

/** Connexion par clé ou webhook entrant : vérifiée chez le fournisseur avant d'être gardée. */
export async function connect(deps: HubDeps, o: Who, input: z.infer<typeof connectInputSchema>) {
  const { manifest: m, adapter } = connectorOf(input.connector);
  if (m.auth === 'oauth2') throw new AppError('invalid_input', 'connexion OAuth attendue');
  const config = parseConfig(m.id, input.config);
  let auth: Auth = {};
  if (adapter.credentials) {
    const parsed = adapter.credentials.safeParse(input.credentials);
    if (!parsed.success)
      throw new AppError(
        'invalid_input',
        'identifiants',
        parsed.error.issues.map((i) => ({ path: `credentials.${i.path.join('.')}`, code: i.code })),
      );
    auth = parsed.data;
  }
  // Essai avant enregistrement : rien n'est gardé si le fournisseur refuse.
  const probe = {
    id: `new:${o.orgId}:${m.id}`,
    connector: m.id,
    organizationId: o.orgId,
    config,
  } as Connection;
  try {
    await adapter.test(contextFor(deps, probe, auth));
  } catch {
    throw new AppError('invalid_input', 'refusé par le fournisseur', [
      { path: 'credentials', code: 'provider_refused' },
    ]);
  }
  let inbound: { url: string; secret?: string } | undefined;
  if (m.id === 'calcom') auth = { ...auth, signingKey: randomBytes(32).toString('hex') };
  let row = await save(deps, o, m, auth, config);
  const url = hookUrl(deps, o.orgId, row.id);
  if (m.id === 'calcom') inbound = { url, secret: auth.signingKey as string };
  // Outils de campagne : adresse à coller dans leurs webhooks pour remonter les rebonds.
  if (m.id === 'whatsapp' || OUTREACH.includes(m.id)) inbound = { url };
  if (m.id === 'calendly') {
    try {
      const sub = await execute(deps, row, (ctx) => subscribeCalendly(ctx, url));
      row = await save(deps, o, m, { ...auth, ...sub }, config);
    } catch {
      await withTenant(deps.db, o, (tx) =>
        tx.delete(schema.connections).where(eq(schema.connections.id, row.id)),
      );
      throw new AppError('invalid_input', 'abonnement Calendly refusé', [
        { path: 'credentials', code: 'subscription_refused' },
      ]);
    }
  }
  return { connection: connectionView(row), ...(inbound ? { inbound } : {}) };
}

export const oauthStartSchema = z.object({ connector: z.string().max(40) }).strict();

export async function startConnectorOAuth(deps: HubDeps, o: Who, connector: string) {
  const { manifest: m } = connectorOf(connector);
  if (!m.oauth) throw new AppError('invalid_input', 'connecteur sans OAuth');
  const app = oauthApp(deps.env, m);
  const state = newState();
  const verifier = newVerifier();
  const t = schema.oauthStates;
  await withTenant(deps.db, o, async (tx) => {
    await tx.delete(t).where(lt(t.expiresAt, new Date()));
    await tx.insert(t).values({
      organizationId: o.orgId,
      userId: o.userId,
      provider: m.id,
      stateHash: sha256Hex(state),
      verifier: encryptSecret(
        verifier,
        { orgId: o.orgId, purpose: 'oauth_verifier' },
        deps.keyring,
      ),
      expiresAt: new Date(Date.now() + 10 * 60_000),
    });
  });
  return {
    url: authorizeUrl(m, app, {
      redirectUri: connectorRedirectUri(deps.baseUrl),
      state,
      verifier,
    }),
  };
}

export async function finishConnectorOAuth(
  deps: HubDeps,
  o: Who,
  input: { code: string; state: string },
) {
  const t = schema.oauthStates;
  // Consommé d'abord : un état ne sert qu'une fois, et seulement à son auteur.
  const [row] = await withTenant(deps.db, o, (tx) =>
    tx
      .delete(t)
      .where(
        and(
          eq(t.stateHash, sha256Hex(input.state)),
          eq(t.userId, o.userId),
          gte(t.expiresAt, new Date()),
        ),
      )
      .returning(),
  );
  if (!row) throw new AppError('invalid_input', 'état OAuth inconnu ou expiré');
  const { manifest: m } = connectorOf(row.provider);
  const app = oauthApp(deps.env, m);
  const verifier = decryptSecret(
    row.verifier as EncryptedSecret,
    { orgId: o.orgId, purpose: 'oauth_verifier' },
    deps.keyring,
  );
  const auth = await exchangeOAuthCode(deps, m, app, {
    code: input.code,
    verifier,
    redirectUri: connectorRedirectUri(deps.baseUrl),
  });
  const [current] = await withTenant(deps.db, o, (tx) =>
    tx.select().from(schema.connections).where(eq(schema.connections.connector, m.id)),
  );
  // Reconnexion : les réglages sont conservés.
  return connectionView(
    await save(deps, o, m, auth, (current?.config as Record<string, unknown>) ?? {}),
  );
}

export const configInputSchema = z
  .object({ config: z.record(z.string().max(40), z.unknown()) })
  .strict();

export async function updateConnection(
  deps: HubDeps,
  o: Who,
  id: string,
  config: Record<string, unknown>,
) {
  return withTenant(deps.db, o, async (tx) => {
    const c = await connectionOr404(tx, id);
    const { manifest: m } = connectorOf(c.connector);
    const next = parseConfig(m.id, config);
    const [row] = await tx
      .update(schema.connections)
      .set({ config: next, events: subscribedEvents(m, next), updatedAt: new Date() })
      .where(eq(schema.connections.id, id))
      .returning();
    await audit(tx, o, 'updated', id, m.id);
    return connectionView(row!);
  });
}

export async function testConnection(deps: HubDeps, o: Who, id: string) {
  const c = await withTenant(deps.db, o, (tx) => connectionOr404(tx, id));
  const { adapter } = connectorOf(c.connector);
  try {
    await execute(deps, c, (ctx) => adapter.test(ctx));
    return { ok: true as const };
  } catch (err) {
    return { ok: false as const, code: (err as { code?: string }).code ?? 'error' };
  }
}

/** Retrait : abonnement et jeton révoqués au mieux, puis suppression (journal et liens compris). */
export async function disconnect(deps: HubDeps, o: Who, id: string): Promise<void> {
  const c = await withTenant(deps.db, o, (tx) => connectionOr404(tx, id));
  const { manifest: m } = connectorOf(c.connector);
  try {
    const auth = openAuth(deps, c);
    if (m.id === 'calendly')
      await unsubscribeCalendly(contextFor(deps, c, auth), String(auth.subscription ?? ''));
    if (m.oauth && oauthConfigured(deps.env, m))
      await revokeOAuth(deps, m, oauthApp(deps.env, m), auth);
  } catch {
    console.warn('[connecteur] révocation impossible');
  }
  await withTenant(deps.db, o, async (tx) => {
    await tx.delete(schema.connections).where(eq(schema.connections.id, id));
    await audit(tx, o, 'disconnected', id, m.id);
  });
}

export async function listSyncRuns(tx: Transaction, connectionId: string) {
  await connectionOr404(tx, connectionId);
  const r = schema.syncRuns;
  return tx
    .select({
      id: r.id,
      kind: r.kind,
      status: r.status,
      created: r.created,
      updated: r.updated,
      skipped: r.skipped,
      failed: r.failed,
      errorCode: r.errorCode,
      log: r.log,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
    })
    .from(r)
    .where(eq(r.connectionId, connectionId))
    .orderBy(desc(r.startedAt))
    .limit(100);
}

/** File des échecs (tous consommateurs asynchrones), sans contenu. */
export async function listFailures(tx: Transaction) {
  const d = schema.eventDeliveries;
  const e = schema.domainEvents;
  return tx
    .select({
      id: d.id,
      consumer: d.consumer,
      event: e.type,
      prospectId: e.subjectId,
      attempts: d.attempts,
      errorCode: d.lastError,
      occurredAt: e.occurredAt,
      failedAt: d.finishedAt,
    })
    .from(d)
    .innerJoin(e, eq(e.id, d.eventId))
    .where(eq(d.state, 'dead'))
    .orderBy(desc(d.finishedAt))
    .limit(200);
}

export async function replayFailure(tx: Transaction, o: Who, id: string) {
  const d = schema.eventDeliveries;
  const [row] = await tx
    .update(d)
    .set({
      state: 'pending',
      attempts: 0,
      nextAttemptAt: new Date(),
      finishedAt: null,
      lastError: null,
    })
    .where(and(eq(d.id, id), eq(d.state, 'dead')))
    .returning({ id: d.id });
  if (!row) throw new AppError('not_found');
  await writeAudit(tx, {
    orgId: o.orgId,
    actorType: 'user',
    actorUserId: o.userId,
    action: 'event.replayed',
    targetType: 'event_delivery',
    targetId: id,
  });
}
