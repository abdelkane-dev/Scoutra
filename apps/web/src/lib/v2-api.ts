'use client';
import * as React from 'react';
import { apiFetch, type ApiError } from './api';

/**
 * Contrat d'interface du concept v2 (missions, « Aujourd'hui », coach, index, développeurs, tables).
 * Les chemins sont regroupés ici pour s'aligner d'un seul endroit sur docs/api.md.
 * Tant qu'une route n'existe pas (404/405/501), l'écran affiche un état « pas encore actif » :
 * aucune donnée n'est jamais inventée côté interface.
 */
export const V2 = {
  coach: '/api/coach/suggest',
  preview: '/api/index/preview',
  templates: '/api/templates',
  today: '/api/today',
  todayAction: (id: string) => `/api/today/${encodeURIComponent(id)}`,
  missions: '/api/missions',
  mission: (id: string) => `/api/missions/${encodeURIComponent(id)}`,
  missionAction: (id: string, a: 'run' | 'pause' | 'resume' | 'stop') =>
    `/api/missions/${encodeURIComponent(id)}/${a}`,
  missionRuns: (id: string) => `/api/missions/${encodeURIComponent(id)}/runs`,
  missionReview: (id: string) => `/api/missions/${encodeURIComponent(id)}/review`,
  keys: '/api/developer/keys',
  key: (id: string) => `/api/developer/keys/${encodeURIComponent(id)}`,
  keyRotate: (id: string) => `/api/developer/keys/${encodeURIComponent(id)}/rotate`,
  usage: '/api/developer/usage',
  openapi: '/api/public/v1/openapi.json',
  webhooks: '/api/webhooks',
  webhook: (id: string) => `/api/webhooks/${encodeURIComponent(id)}`,
  webhookAction: (id: string, a: 'test' | 'rotate-secret') =>
    `/api/webhooks/${encodeURIComponent(id)}/${a}`,
  deliveries: (id: string) => `/api/webhooks/${encodeURIComponent(id)}/deliveries`,
  replay: (id: string, deliveryId: string) =>
    `/api/webhooks/${encodeURIComponent(id)}/deliveries/${encodeURIComponent(deliveryId)}/replay`,
  mailboxes: '/api/mailboxes',
  mailboxConnect: (provider: 'google' | 'microsoft') => `/api/mailboxes/${provider}/connect`,
  mailbox: (id: string) => `/api/mailboxes/${encodeURIComponent(id)}`,
  sendCheck: '/api/send/check',
  sheetsExport: '/api/sheets/export',
  send: '/api/send',
  tables: '/api/tables',
  table: (id: string) => `/api/tables/${encodeURIComponent(id)}`,
  tableColumns: (id: string) => `/api/tables/${encodeURIComponent(id)}/columns`,
  tableEstimate: (id: string) => `/api/tables/${encodeURIComponent(id)}/estimate`,
  tableRun: (id: string) => `/api/tables/${encodeURIComponent(id)}/run`,
} as const;

/** Route absente côté serveur : la fonction n'est pas encore déployée. */
export function isUnavailable(e: ApiError | null): boolean {
  return !!e && (e.status === 404 || e.status === 405 || e.status === 501);
}

/** Comme useApi, avec un état « indisponible » distinct d'une erreur. */
export function useV2<T>(url: string | null) {
  const [data, setData] = React.useState<T | null>(null);
  const [error, setError] = React.useState<ApiError | null>(null);
  const [loading, setLoading] = React.useState(!!url);
  const [tick, setTick] = React.useState(0);
  React.useEffect(() => {
    if (!url) {
      setLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    void apiFetch<T>(url, { signal: ctrl.signal }).then((r) => {
      if (ctrl.signal.aborted) return;
      setData(r.data);
      setError(r.error);
      setLoading(false);
    });
    return () => ctrl.abort();
  }, [url, tick]);
  const reload = React.useCallback(() => setTick((n) => n + 1), []);
  return { data, error, loading, reload, setData, unavailable: isUnavailable(error) };
}

/* ---------------------------------- Types attendus ---------------------------------- */

export type Level = 'guided' | 'standard' | 'expert';

export interface CoachSuggestion {
  id: string;
  title: string;
  reason: string;
  playbook?: string | null;
  channel?: string | null;
  firstMessage?: string | null;
  /** Requête d'index ou cible interprétée, renvoyée telle quelle à l'aperçu et à la mission. */
  target?: unknown;
  countries?: string[];
}

export interface PreviewItem {
  id?: string;
  name: string;
  category?: string | null;
  city?: string | null;
  countryCode?: string | null;
  website?: string | null;
  phone?: string | null;
  source?: string | null;
  license?: string | null;
}
export interface PreviewResult {
  total: number | null;
  items: PreviewItem[];
  attribution?: { source: string; license: string; url?: string | null }[];
}

export interface Template {
  id: string;
  trade: string;
  title: string;
  offer?: string | null;
  description?: string | null;
  countries?: string[];
  channel?: string | null;
  objective?: string | null;
}

export interface TodayItem {
  id: string;
  prospectId: string;
  name: string;
  company?: string | null;
  city?: string | null;
  countryCode?: string | null;
  priority: number;
  reason: string;
  signal?: { type: string; label: string; at?: string | null } | null;
  channel?: string | null;
  draft?: { subject?: string | null; body: string } | null;
  mission?: { id: string; name: string } | null;
}
export interface TodayResult {
  items: TodayItem[];
  doneToday?: number;
  generatedAt?: string | null;
  alerts?: { id: string; title: string; body?: string | null; at: string; href?: string | null }[];
}

export type MissionStatus = 'draft' | 'active' | 'paused' | 'stopped' | 'budget_reached';
export type Cadence = 'daily' | 'weekdays' | 'weekly' | 'manual';
export interface Mission {
  id: string;
  name: string;
  objective: string;
  status: MissionStatus;
  cadence: Cadence;
  countries: string[];
  creditCap: number;
  creditsUsed: number;
  perRun?: number | null;
  delivered?: number;
  nextRunAt?: string | null;
  lastRunAt?: string | null;
  validateProspects?: boolean;
  pauseWhenIdle?: boolean;
  alertEmail?: boolean;
  sources?: string[];
  createdAt?: string;
}
export interface MissionRun {
  id: string;
  startedAt: string;
  finishedAt?: string | null;
  status: 'queued' | 'running' | 'done' | 'failed' | 'skipped';
  found?: number;
  fresh?: number;
  credits?: number;
  log?: string[];
}
export interface ReviewItem {
  id: string;
  name: string;
  city?: string | null;
  countryCode?: string | null;
  reason?: string | null;
  score?: number | null;
}

export interface PublicKey {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt?: string | null;
  expiresAt?: string | null;
  revokedAt?: string | null;
  ratePerMinute?: number | null;
}
export interface Usage {
  ratePerMinute?: number | null;
  month?: { requests: number; credits: number; errors: number };
  byEndpoint?: { endpoint: string; calls: number }[];
}
export interface Webhook {
  id: string;
  url: string;
  description?: string | null;
  events: string[];
  enabled: boolean;
  failing?: boolean;
  disabledReason?: string | null;
  createdAt: string;
}
export interface Delivery {
  id: string;
  event: string;
  createdAt: string;
  status?: number | null;
  attempts: number;
  durationMs?: number | null;
  state?: string | null;
  deliveredAt?: string | null;
}

export type CellState =
  'empty' | 'queued' | 'running' | 'done' | 'not_found' | 'error' | 'unverified' | 'probable';
export interface TableColumn {
  id: string;
  name: string;
  kind: 'field' | 'cascade' | 'ai' | 'formula';
  config?: Record<string, unknown>;
}
export interface TableCell {
  value?: string | null;
  state: CellState;
  source?: string | null;
  cost?: number | null;
}
export interface TableRow {
  id: string;
  cells: Record<string, TableCell>;
}
export interface DataTable {
  id: string;
  name: string;
  rowCount: number;
  columns: TableColumn[];
  rows?: TableRow[];
  updatedAt?: string;
}

export interface Mailbox {
  id: string;
  provider: 'google' | 'microsoft';
  email: string;
  status: 'connected' | 'expired';
  sentToday: number;
  dailyLimit: number;
  dns?: { spf: boolean; dkim: boolean; dmarc: boolean } | null;
  canExportSheets?: boolean;
}
export interface SendCheck {
  allowed: boolean;
  reason?: string | null;
  to?: string | null;
  from?: string | null;
  limitReached?: boolean;
}

/** Permet d'utiliser `t()` avec des identifiants techniques (`index:read`, `prospect.delivered`). */
export const msgId = (s: string) => s.replace(/[.:]/g, '_');
