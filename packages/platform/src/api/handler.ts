/**
 * Passage obligé de l'API publique (indépendant de Next) : clé → organisation et rôle, portée,
 * matrice d'accès, licence, limite de débit, validation Zod, idempotence, consommation, erreurs
 * normalisées. Le serveur MCP appelle les mêmes fonctions.
 */
import { randomUUID } from 'node:crypto';
import { decideAccess, isOrgRole } from '@scoutra/auth/access';
import { AppError, SlidingWindowLimiter, isAppError } from '@scoutra/core';
import { decryptSecret, encryptSecret, sha256Hex, type EncryptedSecret } from '@scoutra/crypto';
import { and, apiTokenByHash, eq, lt, schema, sql, withTenant } from '@scoutra/db';
import { t, type MessageKey } from '@scoutra/i18n';
import type { z } from 'zod';
import { planFor } from '@scoutra/queue';
import { tokenHash } from '../tokens';
import { openApiDocument } from './openapi';
import { ROUTES } from './routes';
import type { Caller, PlatformDeps, Route } from './types';

const MAX_BODY = 1024 * 1024;
const limiters = new Map<number, SlidingWindowLimiter>();
export function takeRate(tokenId: string, perMinute: number): boolean {
  let l = limiters.get(perMinute);
  if (!l) limiters.set(perMinute, (l = new SlidingWindowLimiter(perMinute, 60_000)));
  return l.take(tokenId);
}

function respond(data: unknown, status: number, headers: Record<string, string>) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...headers,
    },
  });
}

/** Vérifie la clé et renvoie l'appelant (401 sans détail si elle n'est pas utilisable). */
export async function authenticate(
  deps: PlatformDeps,
  authorization: string | null,
): Promise<Caller & { ratePerMinute: number }> {
  const secret = /^Bearer\s+(sk_live_[A-Za-z0-9_-]{20,100})$/.exec(authorization ?? '')?.[1];
  if (!secret) throw new AppError('unauthenticated');
  const rec = await apiTokenByHash(deps.db, tokenHash(secret));
  if (!rec || rec.revokedAt || (rec.expiresAt && rec.expiresAt < new Date()))
    throw new AppError('unauthenticated');
  // Créateur retiré de l'organisation ou rôle inconnu : la clé ne vaut plus rien.
  if (!isOrgRole(rec.role)) throw new AppError('unauthenticated');
  if (rec.suspended) throw new AppError('organization_suspended');
  const licenseStatus = deps.licenseStatus
    ? await deps.licenseStatus(rec.orgId, rec.countryCode)
    : 'valid';
  // L'offre fixe l'accès à l'API et son débit maximal (licence : tout).
  let planRate = 600;
  if (deps.mode === 'saas') {
    planRate = await withTenant(
      deps.db,
      { orgId: rec.orgId },
      async (tx) => (await planFor(tx, new Date())).plan.apiRequestsPerMinute,
    );
    if (planRate === 0) throw new AppError('forbidden', 'API non comprise dans l’offre');
  }
  return {
    orgId: rec.orgId,
    userId: rec.createdBy,
    role: rec.role,
    tokenId: rec.tokenId,
    scopes: rec.scopes,
    countryCode: rec.countryCode,
    ratePerMinute: Math.min(rec.ratePerMinute, planRate),
    licenseStatus,
  };
}

/** Portée manquante d'un refus, pour dire au client laquelle demander. */
export const requiredScope = (err: unknown): string | undefined =>
  isAppError(err) && err.code === 'forbidden'
    ? (err.details as { requiredScope?: string } | undefined)?.requiredScope
    : undefined;

export function authorize(caller: Caller, r: Pick<Route, 'scope' | 'action' | 'spends'>): void {
  if (r.scope && !caller.scopes.includes(r.scope))
    throw new AppError('forbidden', `portée ${r.scope} requise`, { requiredScope: r.scope });
  if (r.spends && !caller.scopes.includes('credits:spend'))
    throw new AppError('forbidden', 'portée credits:spend requise (opération payante)', {
      requiredScope: 'credits:spend',
    });
  const d = decideAccess({
    role: caller.role,
    action: r.action,
    // La clé a été créée par une action sensible (2FA) : elle en tient lieu.
    twoFactorEnabled: true,
    enforceTwoFactor: false,
    licenseStatus: caller.licenseStatus,
  });
  if (!d.ok) throw new AppError(d.reason);
}

function match(method: string, path: string) {
  const parts = path.split('/').filter(Boolean);
  for (const r of ROUTES) {
    if (r.method !== method) continue;
    const expected = r.path.split('/').filter(Boolean);
    if (expected.length !== parts.length) continue;
    const params: Record<string, string> = {};
    const ok = expected.every((e, i) => {
      if (e.startsWith(':')) {
        params[e.slice(1)] = parts[i]!;
        return true;
      }
      return e === parts[i];
    });
    if (ok) return { route: r, params };
  }
  return null;
}

export async function recordCall(
  deps: PlatformDeps,
  caller: Caller,
  endpoint: string,
  o: { error: boolean; creditsMc: number },
) {
  const u = schema.apiUsage;
  await withTenant(deps.db, { orgId: caller.orgId }, async (tx) => {
    await tx
      .insert(u)
      .values({
        organizationId: caller.orgId,
        tokenId: caller.tokenId,
        day: new Date().toISOString().slice(0, 10),
        endpoint: endpoint.slice(0, 80),
        requests: 1,
        errors: o.error ? 1 : 0,
        creditsMc: o.creditsMc,
      })
      .onConflictDoUpdate({
        target: [u.organizationId, u.tokenId, u.day, u.endpoint],
        set: {
          requests: sql`${u.requests} + 1`,
          errors: sql`${u.errors} + ${o.error ? 1 : 0}`,
          creditsMc: sql`${u.creditsMc} + ${o.creditsMc}`,
        },
      });
    await tx
      .update(schema.apiTokens)
      .set({ lastUsedAt: new Date() })
      .where(eq(schema.apiTokens.id, caller.tokenId));
  });
}

type Replay = { status: number; data: unknown } | null;

/** Réserve la clé d'idempotence ; renvoie la réponse déjà produite le cas échéant. */
async function claimIdempotency(
  deps: PlatformDeps,
  caller: Caller,
  key: string,
  requestHash: string,
): Promise<Replay> {
  const t_ = schema.apiIdempotency;
  return withTenant(deps.db, { orgId: caller.orgId }, async (tx) => {
    await tx.delete(t_).where(lt(t_.createdAt, sql`now() - interval '24 hours'`));
    const [mine] = await tx
      .insert(t_)
      .values({
        organizationId: caller.orgId,
        tokenId: caller.tokenId,
        idemKey: key,
        requestHash,
      })
      .onConflictDoNothing()
      .returning({ id: t_.id });
    if (mine) return null;
    const [old] = await tx
      .select()
      .from(t_)
      .where(and(eq(t_.tokenId, caller.tokenId), eq(t_.idemKey, key)));
    if (!old || old.requestHash !== requestHash)
      throw new AppError('conflict', 'clé d’idempotence réutilisée pour une autre requête');
    if (old.status === null) throw new AppError('conflict', 'requête identique en cours');
    return {
      status: old.status,
      data: JSON.parse(
        decryptSecret(
          old.response as EncryptedSecret,
          { orgId: caller.orgId, purpose: 'api_idempotency' },
          deps.keyring,
        ),
      ) as unknown,
    };
  });
}

async function settleIdempotency(
  deps: PlatformDeps,
  caller: Caller,
  key: string,
  outcome: { status: number; data: unknown } | null,
) {
  const t_ = schema.apiIdempotency;
  const mine = and(eq(t_.tokenId, caller.tokenId), eq(t_.idemKey, key));
  await withTenant(deps.db, { orgId: caller.orgId }, async (tx) => {
    // Échec : la clé est libérée pour permettre une nouvelle tentative.
    if (!outcome) {
      await tx.delete(t_).where(mine);
      return;
    }
    await tx
      .update(t_)
      .set({
        status: outcome.status,
        response: encryptSecret(
          JSON.stringify(outcome.data),
          { orgId: caller.orgId, purpose: 'api_idempotency' },
          deps.keyring,
        ),
      })
      .where(mine);
  });
}

export async function readBody(req: Request, max = MAX_BODY): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = req.body?.getReader();
  if (!reader) return '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new AppError('invalid_input', 'corps trop volumineux');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function validate(s: z.ZodType | undefined, v: unknown) {
  if (!s) return undefined;
  const r = s.safeParse(v);
  if (!r.success)
    throw new AppError(
      'invalid_input',
      'validation',
      r.error.issues.map((i) => ({ path: i.path.join('.'), code: i.code })),
    );
  return r.data;
}

/** `path` : chemin APRÈS `/api/public/v1`. */
export async function handlePublicRequest(
  deps: PlatformDeps,
  req: Request,
  path: string,
  baseUrl: string,
): Promise<Response> {
  const requestId = randomUUID();
  const headers: Record<string, string> = { 'x-request-id': requestId };
  const locale = req.headers.get('accept-language')?.toLowerCase().startsWith('fr') ? 'fr' : 'en';
  if (req.method === 'GET' && path === '/openapi.json')
    return respond(openApiDocument(baseUrl), 200, headers);

  let caller: (Caller & { ratePerMinute: number }) | undefined;
  let endpoint = '';
  let idemKey: string | null = null;
  try {
    caller = await authenticate(deps, req.headers.get('authorization'));
    const found = match(req.method, path);
    if (!found) throw new AppError('not_found');
    const { route: r, params } = found;
    endpoint = `${r.method} ${r.path}`;
    headers['x-ratelimit-limit'] = String(caller.ratePerMinute);
    if (!takeRate(caller.tokenId, caller.ratePerMinute)) {
      headers['retry-after'] = '60';
      throw new AppError('rate_limited');
    }
    authorize(caller, r);

    let raw = '';
    let body: unknown;
    if (r.method !== 'GET' && r.method !== 'DELETE') {
      raw = await readBody(req);
      if (raw && !req.headers.get('content-type')?.toLowerCase().startsWith('application/json'))
        throw new AppError('invalid_input', 'JSON attendu');
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {
        throw new AppError('invalid_input', 'JSON invalide');
      }
    }
    const url = new URL(req.url);
    const call = {
      deps,
      caller,
      params,
      query: validate(r.query, Object.fromEntries(url.searchParams.entries())),
      body: validate(r.body, body),
      requestId,
      locale: locale as 'fr' | 'en',
    };

    const key = r.method === 'POST' ? req.headers.get('idempotency-key') : null;
    if (key) {
      if (key.length > 200) throw new AppError('invalid_input', 'Idempotency-Key trop longue');
      const replay = await claimIdempotency(
        deps,
        caller,
        key,
        sha256Hex(`${r.method} ${path} ${raw}`),
      );
      if (replay) {
        headers['idempotent-replayed'] = 'true';
        return respond(replay.data, replay.status, headers);
      }
      idemKey = key;
    }
    const result = await r.handler(call as never);
    const status = result.status ?? 200;
    if (idemKey) await settleIdempotency(deps, caller, idemKey, { status, data: result.data });
    await recordCall(deps, caller, endpoint, { error: false, creditsMc: result.creditsMc ?? 0 });
    return respond(result.data, status, headers);
  } catch (err) {
    if (caller && idemKey) await settleIdempotency(deps, caller, idemKey, null);
    if (caller && endpoint)
      await recordCall(deps, caller, endpoint, { error: true, creditsMc: 0 }).catch(
        () => undefined,
      );
    const app = isAppError(err) ? err : null;
    if (!app) console.error('[api publique] erreur :', err instanceof Error ? err.message : '');
    const code = app?.code ?? 'internal';
    const scope = requiredScope(app);
    return respond(
      {
        error: {
          code,
          message: scope
            ? `${t(locale, `errors.${code}` as MessageKey)} (${scope})`
            : t(locale, `errors.${code}` as MessageKey),
          ...(scope ? { requiredScope: scope } : {}),
          requestId,
          ...(app?.code === 'invalid_input' && app.details ? { issues: app.details } : {}),
        },
      },
      app?.status ?? 500,
      headers,
    );
  }
}
