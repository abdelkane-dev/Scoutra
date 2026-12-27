/**
 * Contrat du hub de connecteurs (docs/api.md, « Hub de connecteurs et bus d'événements »).
 * Les formulaires reprennent les schémas des adaptateurs (packages/platform/src/hub/adapters).
 */
export const HUB = {
  connectors: '/api/connectors',
  connections: '/api/connections',
  oauth: '/api/connections/oauth',
  connection: (id: string) => `/api/connections/${encodeURIComponent(id)}`,
  test: (id: string) => `/api/connections/${encodeURIComponent(id)}/test`,
  runs: (id: string) => `/api/connections/${encodeURIComponent(id)}/runs`,
  sync: (id: string) => `/api/connections/${encodeURIComponent(id)}/sync`,
  outreach: (id: string) => `/api/connections/${encodeURIComponent(id)}/outreach`,
  failures: '/api/events/failures',
  replay: (id: string) => `/api/events/failures/${encodeURIComponent(id)}/replay`,
  callback: '/api/oauth/connectors/callback',
} as const;

export type HubCategory =
  | 'crm'
  | 'data'
  | 'chat'
  | 'email'
  | 'outreach'
  | 'calendar'
  | 'messaging'
  | 'enrichment'
  | 'automation'
  | 'developers';
export const CATEGORIES: HubCategory[] = [
  'crm',
  'data',
  'chat',
  'email',
  'outreach',
  'calendar',
  'messaging',
  'enrichment',
  'automation',
  'developers',
];

export type AuthType = 'oauth2' | 'api_key' | 'basic' | 'webhook_entrant' | 'public_api';
export type Capability =
  | 'push_prospect'
  | 'pull_contacts'
  | 'sync_activity'
  | 'send_message'
  | 'enrich'
  | 'trigger_in'
  | 'notify';

export interface Connection {
  id: string;
  connector: string;
  status: 'connected' | 'error' | 'expired';
  /** Réglages, événements et santé : absents sans `integration:manage`. */
  config?: Record<string, unknown>;
  events?: string[];
  health?: {
    lastSuccessAt: string | null;
    lastErrorAt: string | null;
    lastErrorCode: string | null;
    failures: number;
    pausedUntil: string | null;
  };
  createdAt: string;
}
export interface Connector {
  id: string;
  name: string;
  category: Exclude<HubCategory, 'email' | 'developers'>;
  auth: AuthType;
  capabilities: Capability[];
  scopes: string[];
  rateLimitPerMinute: number;
  defaultMapping: Record<string, string> | null;
  configured: boolean;
  connection: Connection | null;
}
export interface HubCatalog {
  items: Connector[];
  excluded: { id: string; name: string }[];
  noticeEvents: string[];
}
export interface SyncRun {
  id: string;
  kind: 'push' | 'pull' | 'event' | 'outreach' | 'inbound' | 'enrich' | 'suppress';
  status: 'running' | 'success' | 'partial' | 'failed';
  created: number;
  updated: number;
  skipped: number;
  failed: number;
  errorCode: string | null;
  log?: { ref: string; action: string; code?: string }[];
  startedAt: string;
  finishedAt: string | null;
}
/** Connexion complète, telle que renvoyée à qui peut la gérer. */
export type ManagedConnection = Connection &
  Required<Pick<Connection, 'config' | 'events' | 'health'>>;

export interface Failure {
  id: string;
  consumer: string;
  event: string;
  prospectId: string | null;
  attempts: number;
  errorCode: string | null;
  occurredAt: string;
  failedAt: string | null;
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

export interface FieldSpec {
  name: string;
  secret?: boolean;
  optional?: boolean;
  numeric?: boolean;
}
const secret = (name: string): FieldSpec => ({ name, secret: true });
const KEY = [secret('apiKey')];

/** Identifiants saisis à la connexion (jamais réaffichés). */
export function credentialFields(c: Pick<Connector, 'id' | 'auth'>): FieldSpec[] {
  if (c.auth === 'oauth2' || c.auth === 'public_api' || c.id === 'calcom') return [];
  if (c.auth === 'webhook_entrant') return [secret('url')];
  if (c.id === 'whatsapp') return [...KEY, secret('appSecret'), secret('verifyToken')];
  return KEY;
}

/** Réglages non secrets propres au connecteur. */
export function configFields(id: string): FieldSpec[] {
  switch (id) {
    case 'airtable':
      return [{ name: 'baseId' }, { name: 'table' }];
    case 'notion':
      return [{ name: 'databaseId' }];
    case 'google_sheets':
      return [{ name: 'spreadsheetId', optional: true }];
    case 'lemlist':
    case 'instantly':
    case 'smartlead':
      return [{ name: 'campaignId' }];
    case 'mailchimp':
      return [{ name: 'listId' }];
    case 'brevo':
      return [{ name: 'listId', numeric: true }];
    case 'whatsapp':
      return [
        { name: 'phoneNumberId' },
        { name: 'wabaId' },
        { name: 'dailyLimit', numeric: true, optional: true },
      ];
    default:
      return [];
  }
}

export type RightsKind = 'out' | 'notice' | 'in' | 'whatsapp' | 'enrich';
export function rightsKind(c: Pick<Connector, 'id' | 'capabilities'>): RightsKind {
  if (c.id === 'whatsapp') return 'whatsapp';
  if (c.capabilities.includes('notify')) return 'notice';
  if (c.capabilities.includes('enrich')) return 'enrich';
  if (c.capabilities.length === 1 && c.capabilities[0] === 'trigger_in') return 'in';
  return 'out';
}

/** Événement reçu d'un outil entrant. */
export const INBOUND_EVENT: Record<string, string> = {
  calendly: 'meeting.booked',
  calcom: 'meeting.booked',
  whatsapp: 'message.replied',
};
