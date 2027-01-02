/**
 * Colonnes de texte libre (saisi ou recopié) des tables d'organisation. Un effacement y masque le
 * nom de la personne ; la purge des copies y masque les coordonnées en opposition. Toute nouvelle
 * colonne texte ou JSON doit être classée ici ou dans NOT_FREE_TEXT (un test le vérifie).
 * Limite : un nom écrit autrement (diminutif, faute) se traite à la main.
 */
import { and, asc, eq, gt, schema, sql, type Transaction } from '@scoutra/db';

const s = schema;
export const FREE_TEXT = [
  { name: 'api_credentials', table: s.apiCredentials, keys: ['label'] },
  { name: 'api_tokens', table: s.apiTokens, keys: ['name'] },
  { name: 'automations', table: s.automations, keys: ['name', 'actionArg'] },
  { name: 'campaigns', table: s.campaigns, keys: ['name', 'promptText'] },
  { name: 'data_tables', table: s.dataTables, keys: ['name'] },
  { name: 'evidence', table: s.evidence, keys: ['snippet'] },
  { name: 'export_logs', table: s.exportLogs, keys: ['name'] },
  { name: 'messages', table: s.messages, keys: ['subject', 'body', 'footer'] },
  { name: 'missions', table: s.missions, keys: ['name', 'objective', 'target'] },
  { name: 'notifications', table: s.notifications, keys: ['title', 'body'] },
  { name: 'pipeline_stages', table: s.pipelineStages, keys: ['labelFr', 'labelEn'] },
  { name: 'prospect_activities', table: s.prospectActivities, keys: ['payload'] },
  { name: 'prospect_lists', table: s.prospectLists, keys: ['name'] },
  { name: 'prospects', table: s.prospects, keys: ['attributes'] },
  { name: 'saved_searches', table: s.savedSearches, keys: ['name', 'filters'] },
  { name: 'saved_views', table: s.savedViews, keys: ['name', 'filters'] },
  { name: 'sequences', table: s.sequences, keys: ['name', 'steps'] },
  { name: 'support_requests', table: s.supportRequests, keys: ['subject', 'message'] },
  { name: 'suppression_list', table: s.suppressionList, keys: ['note'] },
  { name: 'table_columns', table: s.tableColumns, keys: ['name', 'config'] },
  { name: 'target_profiles', table: s.targetProfiles, keys: ['spec'] },
  { name: 'tasks', table: s.tasks, keys: ['title'] },
  { name: 'today_actions', table: s.todayActions, keys: ['reason'] },
  { name: 'webhooks', table: s.webhooks, keys: ['description'] },
] as const;

/**
 * Colonnes texte ou JSON qui ne sont pas du texte libre : codes, identifiants, empreintes,
 * valeurs chiffrées (relues à part), réglages validés, ou journaux sans donnée personnelle.
 */
export const NOT_FREE_TEXT: Record<string, string[]> = {
  api_credentials: ['provider', 'ciphertext', 'wrapped_dek', 'last4'],
  api_idempotency: ['idem_key', 'response'],
  api_tokens: ['prefix'],
  api_usage: ['endpoint'],
  audit_log: ['action', 'target_type', 'target_id', 'user_agent', 'metadata'],
  automations: ['trigger', 'trigger_arg', 'action'],
  billing_events: ['event_id', 'type', 'outcome'],
  bulk_items: ['input', 'status', 'result'],
  bulk_jobs: ['status', 'error_code'],
  campaign_events: ['type', 'payload'],
  campaigns: ['prospecting_model', 'quality', 'cost_mode', 'estimate', 'sources', 'error_code'],
  connections: ['connector', 'status', 'auth', 'config', 'cursor', 'last_error_code'],
  contacts: ['value_encrypted'],
  credit_buckets: ['origin', 'ref'],
  credit_consumptions: ['idempotency_key'],
  credit_ledger: ['ref_type', 'ref_id', 'idempotency_key'],
  data_subject_requests: ['type', 'subject_hint', 'status', 'result'],
  data_tables: ['source'],
  domain_events: ['type', 'data', 'origin', 'dedupe_key'],
  event_deliveries: ['consumer', 'ordering_key', 'state', 'last_error', 'secret'],
  evidence: ['field_path', 'source_code', 'source_url', 'source_license', 'consent_ref'],
  export_logs: ['format', 'filters'],
  inbound_events: ['external_id'],
  invitations: ['email', 'role', 'status'],
  mailboxes: ['provider', 'email', 'tokens', 'status'],
  members: ['role'],
  messages: ['language', 'quality', 'generated_by', 'model', 'status', 'compliance_decision'],
  messaging_optins: ['channel', 'proof', 'source'],
  mission_runs: ['status'],
  missions: ['cadence', 'status'],
  notifications: ['link'],
  oauth_states: ['provider', 'verifier'],
  organizations: [
    'name',
    'slug',
    'logo',
    'metadata',
    'account_type',
    'website_domain',
    'suspended_reason',
  ],
  pipeline_stages: ['key', 'kind'],
  prospect_activities: ['type'],
  prospects: [
    'kind',
    'prospecting_model',
    'display_name',
    'city',
    'website_domain',
    'dedupe_key',
    'rejection_reason',
    'score_reasons',
    'channel_decisions',
    'stage_key',
    'qualification',
  ],
  record_links: ['external_id'],
  sent_emails: ['status', 'provider_message_id'],
  sequence_enrollments: ['status'],
  sequences: ['status'],
  subscriptions: ['plan', 'status', 'provider', 'provider_ref'],
  support_requests: ['category', 'status'],
  suppression_list: ['value_kind', 'display_hint'],
  sync_runs: ['kind', 'status', 'error_code', 'log'],
  bounces: ['kind', 'source', 'refund_status'],
  prospect_merges: ['source_code'],
  quality_sample_items: ['verdict'],
  table_cells: ['state', 'value', 'source'],
  table_columns: ['kind'],
  tasks: ['kind', 'status', 'source'],
  tenant_jobs: ['kind', 'ref_type', 'error_code'],
  today_actions: ['action'],
  usage_events: ['kind', 'provider', 'source'],
  webhook_deliveries: ['event', 'ref', 'state'],
  webhooks: ['url', 'secret', 'disabled_reason'],
};

type Row = Record<string, unknown> & { id: string | number };
type Clean = (text: string) => string;

/** Applique `clean` à toutes les chaînes d'une valeur (texte ou JSON). */
function walk(v: unknown, clean: Clean): unknown {
  if (typeof v === 'string') return clean(v);
  if (Array.isArray(v)) return v.map((x) => walk(x, clean));
  if (v && typeof v === 'object' && !(v instanceof Date))
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, clean)]));
  return v;
}

export function textsOf(rows: Row[], keys: readonly string[]): string[] {
  const out: string[] = [];
  for (const row of rows)
    for (const k of keys)
      walk(row[k], (t) => {
        out.push(t);
        return t;
      });
  return out;
}

/** Lignes d'une entrée dont une colonne répond à `match` (expression SQL), par pages. */
export async function freeTextPage(
  tx: Transaction,
  index: number,
  match: (column: ReturnType<typeof sql>) => ReturnType<typeof sql>,
  o: { after?: string; limit?: number } = {},
): Promise<Row[]> {
  const { table, keys } = FREE_TEXT[index]!;
  const t = table as unknown as typeof s.tasks;
  const columns = table as unknown as Record<string, unknown>;
  const conditions = sql.join(
    keys.map((k) => match(sql`${columns[k]}::text`)),
    sql` or `,
  );
  const q = tx
    .select()
    .from(t)
    .where(and(o.after ? gt(t.id, o.after) : undefined, sql`(${conditions})`))
    .orderBy(asc(t.id));
  return (await (o.limit ? q.limit(o.limit) : q)) as unknown as Row[];
}

/** Réécrit les lignes que `clean` modifie. */
export async function rewriteRows(
  tx: Transaction,
  index: number,
  rows: Row[],
  clean: Clean,
): Promise<number> {
  const { name, table, keys } = FREE_TEXT[index]!;
  const t = table as unknown as typeof s.tasks;
  let changed = 0;
  for (const row of rows) {
    const set: Record<string, unknown> = {};
    for (const k of keys as readonly string[]) {
      const after = walk(row[k], clean);
      if (JSON.stringify(after) !== JSON.stringify(row[k])) set[k] = after;
    }
    if (!Object.keys(set).length) continue;
    // Nom de liste unique dans l'organisation : deux noms masqués restent distincts.
    if (name === 'prospect_lists' && typeof set.name === 'string')
      set.name = `${set.name.slice(0, 110)} ${String(row.id).slice(0, 8)}`;
    await tx
      .update(t)
      .set(set)
      .where(eq(t.id, row.id as string));
    changed++;
  }
  return changed;
}

const words = (v: string) => v.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** Masque des noms de personnes (mots entiers, sans tenir compte de la casse). */
export async function scrubNames(tx: Transaction, names: string[]): Promise<void> {
  const wanted = [...new Set(names.map((n) => n.trim()).filter((n) => n.length >= 3))];
  if (!wanted.length) return;
  const parts = new Set(wanted.flatMap(words).filter((w) => w.length >= 3));
  // Texte recherché d'une vue : retiré dès qu'il reprend un mot entier du nom.
  for (const t of [s.savedViews, s.savedSearches]) {
    const rows = await tx
      .select({ id: t.id, filters: t.filters })
      .from(t)
      .where(sql`${t.filters} ? 'q'`);
    for (const r of rows) {
      const { q, ...rest } = r.filters as { q?: string };
      if (q && words(q).some((w) => parts.has(w)))
        await tx.update(t).set({ filters: rest }).where(eq(t.id, r.id));
    }
  }
  for (const name of wanted) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'giu');
    const needle = name.toLowerCase();
    for (let i = 0; i < FREE_TEXT.length; i++) {
      const rows = await freeTextPage(
        tx,
        i,
        (column) => sql`position(${needle} in lower(${column})) > 0`,
      );
      await rewriteRows(tx, i, rows, (text) => text.replace(pattern, '•••'));
    }
  }
}
