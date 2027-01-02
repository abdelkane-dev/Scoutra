/**
 * Connexions : secrets chiffrés (AAD organisation + connecteur), rafraîchissement OAuth,
 * disjoncteur et santé. Tout appel externe d'un connecteur passe par `execute`.
 */
import { RetryLaterError } from '@scoutra/crm';
import { AppError } from '@scoutra/core';
import { decryptSecret, encryptSecret, type EncryptedSecret, type Keyring } from '@scoutra/crypto';
import { eq, schema, sql, withTenant, type Database, type Transaction } from '@scoutra/db';
import type { Boss } from '@scoutra/queue';
import { airtable, googleSheets, notion } from './adapters/data';
import { brevoCrm, hubspot, pipedrive, salesforce, zoho } from './adapters/crm';
import { apollo, dropcontact, hunter } from './adapters/enrich';
import { calcom, calendly } from './adapters/inbound';
import { discord, slack, teams, whatsapp } from './adapters/messaging';
import { brevo, instantly, lemlist, mailchimp, smartlead } from './adapters/outreach';
import { ProviderError, providerHttp, safeTransport, type Transport } from './http';
import { manifestOf } from './manifests';
import { oauthApp, refreshOAuth } from './oauth';
import type { Adapter, Auth, Ctx, Manifest } from './types';

export interface HubDeps {
  db: Database;
  keyring: Keyring;
  hashKey: Buffer;
  /** URL publique de l'application (redirections, webhooks entrants, liens). */
  baseUrl: string;
  /** Variables d'environnement (identifiants des applications OAuth). */
  env: Record<string, string | undefined>;
  transport?: Transport;
  boss?: () => Promise<Boss>;
  /** Licence : un rebond signalé ne rend aucun crédit. */
  mode?: 'saas' | 'license';
}

export const ADAPTERS: Readonly<Record<string, Adapter>> = {
  hubspot,
  pipedrive,
  salesforce,
  zoho,
  brevo_crm: brevoCrm,
  google_sheets: googleSheets,
  airtable,
  notion,
  slack,
  teams,
  discord,
  lemlist,
  instantly,
  smartlead,
  brevo,
  mailchimp,
  calendly,
  calcom,
  whatsapp,
  hunter,
  apollo,
  dropcontact,
};

export type Connection = typeof schema.connections.$inferSelect;
export type Who = { orgId: string; userId: string };

export function connectorOf(id: string): { manifest: Manifest; adapter: Adapter } {
  const manifest = manifestOf(id);
  const adapter = Object.hasOwn(ADAPTERS, id) ? ADAPTERS[id] : undefined;
  if (!manifest || !adapter) throw new AppError('not_found', 'connecteur inconnu');
  return { manifest, adapter };
}

const purpose = (connector: string) => `connector:${connector}`;

export const sealAuth = (deps: HubDeps, orgId: string, connector: string, auth: Auth) =>
  encryptSecret(JSON.stringify(auth), { orgId, purpose: purpose(connector) }, deps.keyring);

export const openAuth = (deps: HubDeps, conn: Connection): Auth =>
  JSON.parse(
    decryptSecret(
      conn.auth as EncryptedSecret,
      { orgId: conn.organizationId, purpose: purpose(conn.connector) },
      deps.keyring,
    ),
  ) as Auth;

export async function connectionOr404(tx: Transaction, id: string): Promise<Connection> {
  const [c] = await tx.select().from(schema.connections).where(eq(schema.connections.id, id));
  if (!c) throw new AppError('not_found');
  return c;
}

export function contextFor(deps: HubDeps, conn: Connection, auth: Auth): Ctx {
  const { manifest } = connectorOf(conn.connector);
  return {
    auth,
    config: { ...(conn.config as Record<string, unknown>) },
    http: providerHttp({
      transport: deps.transport ?? safeTransport,
      hosts: manifest.hosts,
      perMinute: manifest.rateLimit,
      key: conn.id,
    }),
  };
}

/** Jeton OAuth encore valide ; sinon rafraîchi sous verrou de la connexion (jetons à rotation). */
async function freshAuth(deps: HubDeps, conn: Connection, force = false): Promise<Auth> {
  const { manifest } = connectorOf(conn.connector);
  const auth = openAuth(deps, conn);
  if (!manifest.oauth || !auth.refreshToken) return auth;
  if (!force && (auth.expiresAt ?? 0) > Date.now() + 60_000) return auth;
  return withTenant(deps.db, { orgId: conn.organizationId }, async (tx) => {
    const t = schema.connections;
    const [row] = await tx.select().from(t).where(eq(t.id, conn.id)).for('update');
    if (!row) throw new AppError('not_found');
    const current = openAuth(deps, row);
    // Rafraîchi entre-temps par un autre processus.
    if (current.accessToken !== auth.accessToken) return current;
    const app = oauthApp(deps.env, manifest);
    const next = await refreshOAuth(deps, manifest, app, current);
    await tx
      .update(t)
      .set({ auth: sealAuth(deps, conn.organizationId, conn.connector, next) })
      .where(eq(t.id, conn.id));
    return next;
  });
}

export const BREAKER_AFTER = 5;

type PgUpdateSet = {
  [K in keyof typeof schema.connections.$inferInsert]?:
    (typeof schema.connections.$inferInsert)[K] | ReturnType<typeof sql>;
};

const codeOf = (err: unknown) =>
  (err instanceof ProviderError || err instanceof AppError ? err.code : 'error').slice(0, 60);

/**
 * Un appel (ou une suite d'appels) sur une connexion : disjoncteur, jeton à jour, une reprise
 * après 401, santé enregistrée. Les réglages modifiés par l'adaptateur sont conservés.
 */
export async function execute<T>(
  deps: HubDeps,
  conn: Connection,
  fn: (ctx: Ctx) => Promise<T>,
): Promise<T> {
  if (conn.openUntil && conn.openUntil > new Date())
    throw new RetryLaterError(
      Math.ceil((conn.openUntil.getTime() - Date.now()) / 1000),
      'circuit_open',
    );
  const t = schema.connections;
  const save = (set: PgUpdateSet) =>
    withTenant(deps.db, { orgId: conn.organizationId }, (tx) =>
      tx.update(t).set(set).where(eq(t.id, conn.id)),
    );
  let ctx: Ctx | undefined;
  // Seules les clés modifiées par l'adaptateur sont fusionnées : un réglage changé entre-temps
  // par un administrateur n'est jamais réécrit avec la copie lue au début.
  const changed = () => {
    const before = conn.config as Record<string, unknown>;
    const diff = Object.fromEntries(
      Object.entries(ctx?.config ?? {}).filter(
        ([k, v]) => JSON.stringify(v) !== JSON.stringify(before[k]),
      ),
    );
    return Object.keys(diff).length
      ? { config: sql`${t.config} || ${JSON.stringify(diff)}::jsonb` }
      : {};
  };
  try {
    ctx = contextFor(deps, conn, await freshAuth(deps, conn));
    let out: T;
    try {
      out = await fn(ctx);
    } catch (err) {
      const oauth = connectorOf(conn.connector).manifest.oauth;
      if (!(err instanceof ProviderError && err.code === 'unauthorized' && oauth)) throw err;
      ctx = contextFor(deps, conn, await freshAuth(deps, conn, true));
      out = await fn(ctx);
    }
    await save({
      ...changed(),
      status: 'connected',
      failures: 0,
      openUntil: null,
      lastSuccessAt: new Date(),
      lastErrorCode: null,
    });
    return out;
  } catch (err) {
    if (err instanceof ProviderError && err.code === 'rate_limited')
      throw new RetryLaterError(err.retryAfter);
    const expired = err instanceof ProviderError && err.code === 'unauthorized';
    // Seules les pannes du fournisseur ouvrent le disjoncteur, pas un refus de données.
    const outage = err instanceof ProviderError && err.code === 'provider_unavailable';
    const [after] = await withTenant(deps.db, { orgId: conn.organizationId }, (tx) =>
      tx
        .update(t)
        .set({
          lastErrorAt: new Date(),
          lastErrorCode: codeOf(err),
          ...(expired ? { status: 'expired' } : {}),
          ...(outage ? { failures: sql`${t.failures} + 1` } : {}),
          ...changed(),
        })
        .where(eq(t.id, conn.id))
        .returning({ failures: t.failures }),
    );
    if (outage && after && after.failures >= BREAKER_AFTER)
      await save({
        openUntil: new Date(
          Date.now() + Math.min(5 * 2 ** (after.failures - BREAKER_AFTER), 60) * 60_000,
        ),
      });
    throw err;
  }
}
