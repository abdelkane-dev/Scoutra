import type { z } from 'zod';
import type { Http } from './http';

export type ConnectorCategory =
  'crm' | 'data' | 'chat' | 'outreach' | 'calendar' | 'messaging' | 'enrichment' | 'automation';

export type AuthType = 'oauth2' | 'api_key' | 'basic' | 'webhook_entrant' | 'public_api';

export type Capability =
  | 'push_prospect'
  | 'pull_contacts'
  | 'sync_activity'
  | 'send_message'
  | 'enrich'
  | 'trigger_in'
  | 'notify';

export interface OAuthSpec {
  authorizeUrl: string;
  tokenUrl: string;
  revokeUrl?: string;
  scopes: string[];
  /** Variables d'environnement de l'application créée chez le fournisseur. */
  env: { id: string; secret: string };
  extraAuthorize?: Record<string, string>;
  /** Identifiants de l'application en en-tête Basic (sinon dans le corps). */
  basicClientAuth?: boolean;
  /** Champ de la réponse de jeton portant l'URL de base de l'API. */
  baseUrlField?: 'instance_url' | 'api_domain';
}

export interface Manifest {
  id: string;
  name: string;
  category: ConnectorCategory;
  auth: AuthType;
  capabilities: Capability[];
  /** Droits de données : ce qui sort, ce qui peut être conservé. */
  dataRights: string;
  /** `*` : pas de restriction propre au connecteur (le garde-fou pays s'applique aux envois). */
  countries: string[];
  /** Appels par minute et par connexion (sous les limites publiées du fournisseur). */
  rateLimit: number;
  hosts: string[];
  docs: string;
  oauth?: OAuthSpec;
  /** Champs externes → champs Scoutra par défaut (modifiable par connexion). */
  mapping?: Record<string, SourceField>;
}

export const SOURCE_FIELDS = [
  'name',
  'email',
  'phone',
  'website',
  'city',
  'country',
  'score',
  'url',
] as const;
export type SourceField = (typeof SOURCE_FIELDS)[number];

/** Prospect tel qu'il peut sortir (droits des sources déjà appliqués). */
export interface OutRecord {
  prospectId: string;
  name: string;
  email?: string;
  phone?: string;
  website?: string;
  city?: string;
  country: string;
  score?: number;
  /** Fiche dans Scoutra. */
  url: string;
}

export interface Auth {
  accessToken?: string;
  refreshToken?: string | null;
  expiresAt?: number;
  baseUrl?: string;
  apiKey?: string;
  url?: string;
  [k: string]: unknown;
}

export interface Suppression {
  prospectId: string;
  externalId?: string;
  email?: string;
  /** Effacement demandé (sinon opposition). */
  erase: boolean;
  /** Note à inscrire sur la fiche distante, sans donnée personnelle. */
  text: string;
}

export interface Ctx {
  auth: Auth;
  config: Record<string, unknown>;
  http: Http;
}

export interface PushItem {
  record: OutRecord;
  fields: Record<string, string | number>;
  externalId?: string;
  /** false : un enregistrement déjà présent chez le client n'est jamais modifié. */
  overwrite: boolean;
}
export interface PushResult {
  externalId: string;
  action: 'created' | 'updated' | 'skipped';
}
export interface RemoteContact {
  externalId: string;
  email?: string;
  domain?: string;
}
export interface Enrichment {
  contacts: { channel: 'email' | 'phone'; value: string }[];
  attributes: Record<string, string | number>;
}

export interface Adapter {
  /** Secrets saisis par l'utilisateur (hors OAuth). */
  credentials?: z.ZodType<Auth>;
  /** Réglages non secrets propres au connecteur. */
  config?: z.ZodType<Record<string, unknown>>;
  test(ctx: Ctx): Promise<void>;
  push?(ctx: Ctx, item: PushItem): Promise<PushResult>;
  pull?(ctx: Ctx, cursor: unknown): Promise<{ items: RemoteContact[]; cursor: unknown }>;
  note?(ctx: Ctx, externalId: string, text: string): Promise<void>;
  notify?(ctx: Ctx, text: string): Promise<void>;
  /**
   * Retire ou désinscrit la personne. `manual` : l'outil ne le permet pas entièrement,
   * l'utilisateur doit finir à la main (il en est averti).
   */
  suppress?(ctx: Ctx, q: Suppression): Promise<'removed' | 'manual'>;
  enrich?(ctx: Ctx, q: { domain: string; name: string; country: string }): Promise<Enrichment>;
}
