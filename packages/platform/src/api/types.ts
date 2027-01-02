import type { VerifyDeps } from '@scoutra/agents';
import type { Action } from '@scoutra/auth/access';
import type { OrgRole } from '@scoutra/core';
import type { Keyring } from '@scoutra/crypto';
import type { Database } from '@scoutra/db';
import type { Boss } from '@scoutra/queue';
import type { z } from 'zod';
import type { Mode } from '../billing';
import type { SiteReader } from '../enrich';
import type { ApiScope } from '../tokens';

export interface PlatformDeps {
  db: Database;
  boss: () => Promise<Boss>;
  mode: Mode;
  keyring: Keyring;
  hashKey: Buffer;
  /** Mode licence : état de la licence de l'organisation (SaaS : absent). */
  licenseStatus?: (
    orgId: string,
    countryCode: string,
  ) => Promise<'valid' | 'grace' | 'read_only' | 'invalid'>;
  readSite?: SiteReader;
  /** Vérification des coordonnées (MX, Reacher si configuré). */
  verify?: VerifyDeps;
}

/** Appelant authentifié par une clé d'API. */
export interface Caller {
  orgId: string;
  /** Créateur de la clé : les droits et la portée des données sont les siens. */
  userId: string;
  role: OrgRole;
  tokenId: string;
  scopes: string[];
  countryCode: string;
  licenseStatus: 'valid' | 'grace' | 'read_only' | 'invalid';
}

export interface Call<Q = unknown, B = unknown> {
  deps: PlatformDeps;
  caller: Caller;
  params: Record<string, string>;
  query: Q;
  body: B;
  requestId: string;
  locale: 'fr' | 'en';
}

export interface Result {
  data: unknown;
  status?: number;
  creditsMc?: number;
}

export interface Route {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  /** Chemin sous /api/public/v1, paramètres `:id`. */
  path: string;
  /** `null` : accessible à toute clé valide. */
  scope: ApiScope | null;
  action: Action;
  /** Dépense des crédits : la portée `credits:spend` est exigée en plus (revue B5). */
  spends?: boolean;
  summary: string;
  query?: z.ZodType;
  body?: z.ZodType;
  handler: (call: Call<never, never>) => Promise<Result>;
}

export function route<Q extends z.ZodType, B extends z.ZodType>(
  def: Omit<Route, 'handler' | 'query' | 'body'> & {
    query?: Q;
    body?: B;
    handler: (call: Call<z.infer<Q>, z.infer<B>>) => Promise<Result>;
  },
): Route {
  return def as unknown as Route;
}
