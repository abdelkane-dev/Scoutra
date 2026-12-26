/**
 * Appels sortants des connecteurs : `safeFetch` (anti-SSRF), hôtes épinglés par manifeste, limite
 * de débit par connexion, erreurs normalisées. Aucune URL ni en-tête n'est journalisé (certaines
 * API mettent la clé dans l'URL).
 */
import { AppError, SlidingWindowLimiter, safeFetch } from '@scoutra/core';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface TransportRequest {
  method: HttpMethod;
  headers: Record<string, string>;
  body?: string;
}
export interface TransportResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  json: unknown;
}
export type Transport = (url: string, req: TransportRequest) => Promise<TransportResponse>;

export const safeTransport: Transport = async (url, req) => {
  const res = await safeFetch(url, {
    method: req.method,
    headers: req.headers,
    body: req.body,
    timeoutMs: 15_000,
    totalTimeoutMs: 25_000,
    maxBytes: 2 * 1024 * 1024,
    maxRedirects: 0,
  });
  let json: unknown;
  try {
    json = res.body.length ? JSON.parse(res.body.toString('utf8')) : null;
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, json };
};

export type ProviderErrorCode =
  | 'unauthorized'
  | 'rate_limited'
  | 'provider_unavailable'
  | 'provider_rejected'
  | 'host_not_allowed';

export class ProviderError extends Error {
  constructor(
    readonly code: ProviderErrorCode,
    readonly status = 0,
    readonly retryAfter = 60,
  ) {
    super(code);
  }
}

/** `api.exemple.com` exact ou suffixe `.exemple.com`. */
export function hostAllowed(url: string, hosts: readonly string[]): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443'))
    return false;
  return hosts.some((h) => (h.startsWith('.') ? u.hostname.endsWith(h) : u.hostname === h));
}

export interface Request {
  method?: HttpMethod;
  headers?: Record<string, string>;
  /** Corps JSON. */
  json?: unknown;
  /** Corps `application/x-www-form-urlencoded`. */
  form?: Record<string, string>;
  /** Statuts non 2xx acceptés (ex. 404 à la recherche, 409 déjà présent). */
  allow?: number[];
}

export type Http = (url: string, req?: Request) => Promise<{ status: number; json: unknown }>;

const limiters = new Map<string, SlidingWindowLimiter>();

export function providerHttp(o: {
  transport: Transport;
  hosts: readonly string[];
  /** Requêtes par minute, par connexion. */
  perMinute: number;
  key: string;
}): Http {
  return async (url, req = {}) => {
    if (!hostAllowed(url, o.hosts)) throw new ProviderError('host_not_allowed');
    let limiter = limiters.get(o.key);
    if (!limiter) limiters.set(o.key, (limiter = new SlidingWindowLimiter(o.perMinute, 60_000)));
    if (!limiter.take(o.key)) throw new ProviderError('rate_limited', 429, 60);
    const headers: Record<string, string> = { accept: 'application/json', ...req.headers };
    let body: string | undefined;
    if (req.json !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(req.json);
    } else if (req.form) {
      headers['content-type'] = 'application/x-www-form-urlencoded';
      body = new URLSearchParams(req.form).toString();
    }
    let res: TransportResponse;
    try {
      res = await o.transport(url, { method: req.method ?? 'GET', headers, body });
    } catch (err) {
      if (err instanceof AppError && err.code !== 'blocked_url') throw err;
      throw new ProviderError('provider_unavailable');
    }
    const { status } = res;
    if ((status >= 200 && status < 300) || req.allow?.includes(status))
      return { status, json: res.json };
    if (status === 401) throw new ProviderError('unauthorized', status);
    if (status === 429) {
      const after = Number(res.headers['retry-after']);
      throw new ProviderError(
        'rate_limited',
        status,
        Number.isFinite(after) && after > 0 ? Math.min(after, 3600) : 60,
      );
    }
    if (status >= 500) throw new ProviderError('provider_unavailable', status);
    throw new ProviderError('provider_rejected', status);
  };
}

/** Lecture prudente d'une réponse inconnue : `get(json, 'data', 0, 'id')`. */
export function get(value: unknown, ...path: (string | number)[]): unknown {
  let cur = value;
  for (const k of path) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string | number, unknown>)[k];
  }
  return cur;
}
export const str = (v: unknown): string | undefined =>
  typeof v === 'string' && v ? v : typeof v === 'number' ? String(v) : undefined;
export const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
