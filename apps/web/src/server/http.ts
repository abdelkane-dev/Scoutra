import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import type { z } from 'zod';
import { AppError, SlidingWindowLimiter, isAppError } from '@scoutra/core';
import type { Action } from '@scoutra/auth';
import { LOCALE_COOKIE, negotiateLocale, t, type MessageKey } from '@scoutra/i18n';
import { getEnv } from './env';
import { requireOperator, requireOrgAccess, type OrgContext, type SessionUser } from './session';

const MAX_BODY_BYTES = 64 * 1024;
/** Raisons de refus que l'interface explique (liste blanche : rien d'autre ne sort). */
const REASONS = new Set([
  'opposition',
  'not_approved',
  'individual_without_consent',
  'channel_not_allowed',
  'no_optin',
  'no_phone',
  'invalid_phone',
  'connection_lost',
  'already_sent',
  'individual',
  'no_website',
  'provider_refused',
  'provider_managed',
  'no_subscription',
  'already_active',
  'own_organization',
  'daily_cap',
  'retry_later',
  'start_date',
  'managed_offline',
  'confirm_plan_change',
]);
const NO_STORE = { 'cache-control': 'no-store' };

export function json(data: unknown, init: { status?: number } = {}) {
  return NextResponse.json(data, { status: init.status ?? 200, headers: NO_STORE });
}

function errorResponse(req: NextRequest, err: unknown) {
  const locale = negotiateLocale(
    req.headers.get('accept-language'),
    req.cookies.get(LOCALE_COOKIE)?.value,
  );
  if (isAppError(err)) {
    const known = err.message === 'no_active_organization' ? 'no_active_organization' : err.code;
    const body: Record<string, unknown> = {
      code: known,
      message: t(locale, `errors.${known}` as MessageKey),
    };
    if (err.code === 'invalid_input' && err.details) body.issues = err.details;
    if (REASONS.has(err.message)) body.reason = err.message;
    return NextResponse.json({ error: body }, { status: err.status, headers: NO_STORE });
  }
  // Erreur inattendue : rien de technique vers le client, message court dans les journaux.
  console.error('[api] erreur interne :', err instanceof Error ? err.message : 'inconnue');
  return NextResponse.json(
    { error: { code: 'internal', message: t(locale, 'errors.internal') } },
    { status: 500, headers: NO_STORE },
  );
}

/** Mutation : l'origine doit être l'application elle-même (défense CSRF en plus de SameSite). */
function assertSameOrigin(req: NextRequest) {
  const env = getEnv();
  const allowed = new Set(
    [env.BETTER_AUTH_URL, ...(env.SCOUTRA_TRUSTED_ORIGINS?.split(',') ?? [])].map((o) => {
      try {
        return new URL(o.trim()).origin;
      } catch {
        return '';
      }
    }),
  );
  const origin = req.headers.get('origin');
  if (!origin || !allowed.has(origin)) throw new AppError('forbidden', 'origine refusée');
}

/** Lit le corps en flux et s'arrête dès la limite (envoi « chunked » compris, audit B4). */
export async function readBounded(req: Request, max: number): Promise<string> {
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

async function readJson(req: NextRequest): Promise<unknown> {
  if (!req.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    throw new AppError('invalid_input', 'JSON attendu');
  }
  const declared = Number(req.headers.get('content-length') ?? 0);
  if (declared > MAX_BODY_BYTES) throw new AppError('invalid_input', 'corps trop volumineux');
  const text = await readBounded(req, MAX_BODY_BYTES);
  try {
    return JSON.parse(text);
  } catch {
    throw new AppError('invalid_input', 'JSON invalide');
  }
}

function validate<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> {
  const r = schema.safeParse(value);
  if (!r.success) {
    throw new AppError(
      'invalid_input',
      'validation',
      r.error.issues.map((i) => ({ path: i.path.join('.'), code: i.code })),
    );
  }
  return r.data;
}

type RouteCtx = { params: Promise<Record<string, string | string[]>> };

/** Limite par défaut des routes métier : par organisation ET par route. */
const DEFAULT_ORG_LIMIT = { max: 120, windowMs: 60_000 };
const limiters = new Map<string, SlidingWindowLimiter>();
function limiterFor(key: string, cfg: { max: number; windowMs: number }) {
  let l = limiters.get(key);
  if (!l) limiters.set(key, (l = new SlidingWindowLimiter(cfg.max, cfg.windowMs)));
  return l;
}

type Common<B extends z.ZodType, P extends z.ZodType> = { body?: B; params?: P };
/** Route métier : action OBLIGATOIRE, contrôlée par requireOrgAccess avant le gestionnaire. */
type ProtectedOpts<B extends z.ZodType, P extends z.ZodType> = Common<B, P> & {
  action: Action;
  public?: never;
  operator?: never;
  /** Limite de débit par organisation pour cette route. */
  rateLimit?: { max: number; windowMs: number };
};
/** Route publique : doit être déclarée EXPLICITEMENT (`public: true`). */
type PublicOpts<B extends z.ZodType, P extends z.ZodType> = Common<B, P> & {
  public: true;
  action?: never;
  operator?: never;
};
/** Route de la console opérateur (SaaS) : rôle plateforme + 2FA, limite par opérateur. */
type OperatorOpts<B extends z.ZodType, P extends z.ZodType> = Common<B, P> & {
  operator: true;
  action?: never;
  public?: never;
  rateLimit?: { max: number; windowMs: number };
};
export interface OperatorContext {
  user: SessionUser;
}

type Input<B extends z.ZodType, P extends z.ZodType, C> = {
  req: NextRequest;
  body: z.infer<B>;
  params: z.infer<P>;
  ctx: C;
};
type Handler = (req: NextRequest, ctx: RouteCtx) => Promise<Response>;

/**
 * Enveloppe commune des Route Handlers (refus par défaut) :
 * - `action` obligatoire (contrôle d'accès centralisé + limite par organisation), sauf route
 *   déclarée `public: true` ou `operator: true` (console opérateur) ;
 * - validation Zod du corps et des paramètres, contrôle d'origine sur les mutations ;
 * - erreurs traduites sans fuite d'information.
 */
export function apiRoute<
  B extends z.ZodType = z.ZodUndefined,
  P extends z.ZodType = z.ZodUndefined,
>(
  opts: ProtectedOpts<B, P>,
  handler: (input: Input<B, P, OrgContext>) => Promise<Response>,
): Handler;
export function apiRoute<
  B extends z.ZodType = z.ZodUndefined,
  P extends z.ZodType = z.ZodUndefined,
>(opts: PublicOpts<B, P>, handler: (input: Input<B, P, null>) => Promise<Response>): Handler;
export function apiRoute<
  B extends z.ZodType = z.ZodUndefined,
  P extends z.ZodType = z.ZodUndefined,
>(
  opts: OperatorOpts<B, P>,
  handler: (input: Input<B, P, OperatorContext>) => Promise<Response>,
): Handler;
export function apiRoute<B extends z.ZodType, P extends z.ZodType>(
  opts: ProtectedOpts<B, P> | PublicOpts<B, P> | OperatorOpts<B, P>,
  // `never` : compatible avec les deux surcharges (contravariance) ; le contexte réel est
  // OrgContext si `action`, null si `public`.
  handler: (input: Input<B, P, never>) => Promise<Response>,
): Handler {
  const run = handler as (
    input: Input<B, P, OrgContext | OperatorContext | null>,
  ) => Promise<Response>;
  const action = 'action' in opts ? opts.action : undefined;
  const operator = 'operator' in opts && opts.operator === true;
  if (!action && !operator && opts.public !== true) {
    throw new Error('apiRoute : préciser `action`, `operator: true` ou `public: true`');
  }
  const limit = 'rateLimit' in opts && opts.rateLimit ? opts.rateLimit : DEFAULT_ORG_LIMIT;

  return async (req, rctx) => {
    try {
      const mutation = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
      if (mutation) assertSameOrigin(req);
      let ctx: OrgContext | OperatorContext | null = null;
      const routeKey = () =>
        `${req.method} ${req.nextUrl.pathname.replace(/[0-9a-f-]{36}/gi, ':id')}`;
      if (action) {
        const org = await requireOrgAccess(action);
        if (!limiterFor(routeKey(), limit).take(org.orgId)) throw new AppError('rate_limited');
        ctx = org;
      } else if (operator) {
        const user = await requireOperator();
        if (!limiterFor(routeKey(), limit).take(user.id)) throw new AppError('rate_limited');
        ctx = { user };
      }
      const body = opts.body ? validate(opts.body, await readJson(req)) : undefined;
      const params = opts.params ? validate(opts.params, await rctx.params) : undefined;
      return await run({ req, body: body as z.infer<B>, params: params as z.infer<P>, ctx });
    } catch (err) {
      return errorResponse(req, err);
    }
  };
}

export { AppError };
