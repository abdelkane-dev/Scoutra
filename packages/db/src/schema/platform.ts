/**
 * Tables de la plateforme (API publique, webhooks, traitements en masse). Mêmes règles que
 * tenant.ts : `organization_id` partout, RLS FORCE (migrations), clés étrangères composites.
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  char,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { organizations, users } from './auth';
import { prospects } from './tenant';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const orgId = () =>
  uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' });

/** Clés de l'API publique : seule l'empreinte SHA-256 est conservée. */
export const apiTokens = pgTable(
  'api_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: orgId(),
    name: varchar('name', { length: 100 }).notNull(),
    /** Début visible de la clé (`sk_live_abc123`), pour la reconnaître. */
    prefix: varchar('prefix', { length: 20 }).notNull(),
    tokenHash: char('token_hash', { length: 64 }).notNull().unique(),
    scopes: text('scopes').array().notNull(),
    /** La clé ne peut jamais plus que son créateur (rôle relu à chaque appel). */
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    ratePerMinute: integer('rate_per_minute').notNull().default(60),
    expiresAt: ts('expires_at'),
    revokedAt: ts('revoked_at'),
    lastUsedAt: ts('last_used_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    unique('api_tokens_org_id_unique').on(t.organizationId, t.id),
    index('api_tokens_org_idx').on(t.organizationId, t.createdAt),
  ],
);

/** Consommation par clé, jour et point d'entrée. */
export const apiUsage = pgTable(
  'api_usage',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    organizationId: orgId(),
    tokenId: uuid('token_id').notNull(),
    day: date('day').notNull(),
    endpoint: varchar('endpoint', { length: 80 }).notNull(),
    requests: integer('requests').notNull().default(0),
    errors: integer('errors').notNull().default(0),
    creditsMc: bigint('credits_mc', { mode: 'number' }).notNull().default(0),
  },
  (t) => [
    unique('api_usage_unique').on(t.organizationId, t.tokenId, t.day, t.endpoint),
    foreignKey({
      name: 'api_usage_token_fk',
      columns: [t.organizationId, t.tokenId],
      foreignColumns: [apiTokens.organizationId, apiTokens.id],
    }).onDelete('cascade'),
  ],
);

/** Réponses rejouées pour un même `Idempotency-Key` (chiffrées, 24 h). */
export const apiIdempotency = pgTable(
  'api_idempotency',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: orgId(),
    tokenId: uuid('token_id').notNull(),
    idemKey: varchar('idem_key', { length: 200 }).notNull(),
    requestHash: char('request_hash', { length: 64 }).notNull(),
    status: integer('status'),
    response: jsonb('response'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    unique('api_idempotency_unique').on(t.organizationId, t.tokenId, t.idemKey),
    foreignKey({
      name: 'api_idempotency_token_fk',
      columns: [t.organizationId, t.tokenId],
      foreignColumns: [apiTokens.organizationId, apiTokens.id],
    }).onDelete('cascade'),
  ],
);

export const bulkJobs = pgTable(
  'bulk_jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: orgId(),
    createdBy: uuid('created_by'),
    status: varchar('status', { length: 12 }).notNull().default('queued'),
    deep: boolean('deep').notNull().default(false),
    total: integer('total').notNull(),
    done: integer('done').notNull().default(0),
    found: integer('found').notNull().default(0),
    creditsMc: bigint('credits_mc', { mode: 'number' }).notNull().default(0),
    errorCode: varchar('error_code', { length: 60 }),
    createdAt: ts('created_at').notNull().defaultNow(),
    finishedAt: ts('finished_at'),
  },
  (t) => [
    unique('bulk_jobs_org_id_unique').on(t.organizationId, t.id),
    index('bulk_jobs_org_idx').on(t.organizationId, t.createdAt),
    check(
      'bulk_jobs_status_valid',
      sql`${t.status} in ('queued', 'running', 'completed', 'failed')`,
    ),
  ],
);

export const bulkItems = pgTable(
  'bulk_items',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    organizationId: orgId(),
    jobId: uuid('job_id').notNull(),
    position: integer('position').notNull(),
    input: jsonb('input').notNull(),
    status: varchar('status', { length: 12 }).notNull().default('pending'),
    /** Fiche trouvée, chiffrée par enveloppe (coordonnées). */
    result: jsonb('result'),
    creditsMc: bigint('credits_mc', { mode: 'number' }).notNull().default(0),
  },
  (t) => [
    unique('bulk_items_job_position_unique').on(t.organizationId, t.jobId, t.position),
    foreignKey({
      name: 'bulk_items_job_fk',
      columns: [t.organizationId, t.jobId],
      foreignColumns: [bulkJobs.organizationId, bulkJobs.id],
    }).onDelete('cascade'),
    check('bulk_items_status_valid', sql`${t.status} in ('pending', 'done', 'not_found', 'error')`),
  ],
);

export const webhooks = pgTable(
  'webhooks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: orgId(),
    url: varchar('url', { length: 2048 }).notNull(),
    description: varchar('description', { length: 200 }),
    events: text('events').array().notNull(),
    /** Secret de signature chiffré par enveloppe (doit être relu pour signer). */
    secret: jsonb('secret').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    /** Échecs consécutifs ; désactivation au-delà du seuil. */
    failures: integer('failures').notNull().default(0),
    disabledReason: varchar('disabled_reason', { length: 60 }),
    /** Clé d'API qui a créé l'abonnement : clé révoquée ou changée = webhook désactivé. */
    tokenId: uuid('token_id'),
    createdBy: uuid('created_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    unique('webhooks_org_id_unique').on(t.organizationId, t.id),
    index('webhooks_org_idx').on(t.organizationId),
  ],
);

/** Boîte d'envoi des webhooks (transactionnelle) : identifiants seulement, rendu à la livraison. */
export const webhookDeliveries = pgTable(
  'webhook_deliveries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: orgId(),
    webhookId: uuid('webhook_id').notNull(),
    event: varchar('event', { length: 60 }).notNull(),
    ref: jsonb('ref').notNull().default({}),
    state: varchar('state', { length: 12 }).notNull().default('pending'),
    status: integer('status'),
    attempts: integer('attempts').notNull().default(0),
    durationMs: integer('duration_ms'),
    nextAttemptAt: ts('next_attempt_at').notNull().defaultNow(),
    createdAt: ts('created_at').notNull().defaultNow(),
    deliveredAt: ts('delivered_at'),
  },
  (t) => [
    index('webhook_deliveries_hook_idx').on(t.organizationId, t.webhookId, t.createdAt),
    index('webhook_deliveries_due_idx').on(t.state, t.nextAttemptAt),
    foreignKey({
      name: 'webhook_deliveries_hook_fk',
      columns: [t.organizationId, t.webhookId],
      foreignColumns: [webhooks.organizationId, webhooks.id],
    }).onDelete('cascade'),
    check('webhook_deliveries_state_valid', sql`${t.state} in ('pending', 'delivered', 'failed')`),
  ],
);

/** Objectif continu : recherches planifiées, plafond de crédits, validation humaine. */
export const missions = pgTable(
  'missions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: orgId(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    name: varchar('name', { length: 200 }).notNull(),
    objective: varchar('objective', { length: 2000 }).notNull(),
    countries: text('countries').array().notNull(),
    /** Cible structurée (coach ou index), sinon interprétation déterministe de l'objectif. */
    target: jsonb('target'),
    cadence: varchar('cadence', { length: 10 }).notNull().default('daily'),
    status: varchar('status', { length: 16 }).notNull().default('active'),
    /** Plafond total de la mission, en crédits ; `consumedMc` ne le dépasse jamais. */
    creditCap: integer('credit_cap').notNull(),
    consumedMc: bigint('consumed_mc', { mode: 'number' }).notNull().default(0),
    perRun: integer('per_run').notNull().default(20),
    validateProspects: boolean('validate_prospects').notNull().default(false),
    pauseWhenIdle: boolean('pause_when_idle').notNull().default(true),
    alertEmail: boolean('alert_email').notNull().default(false),
    nextRunAt: ts('next_run_at'),
    lastRunAt: ts('last_run_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique('missions_org_id_unique').on(t.organizationId, t.id),
    index('missions_org_idx').on(t.organizationId, t.createdAt),
    check('missions_cadence_valid', sql`${t.cadence} in ('daily', 'weekdays', 'weekly', 'manual')`),
    check(
      'missions_status_valid',
      sql`${t.status} in ('draft', 'active', 'paused', 'stopped', 'budget_reached')`,
    ),
    check('missions_budget_valid', sql`${t.creditCap} > 0 and ${t.perRun} > 0`),
  ],
);

export const missionRuns = pgTable(
  'mission_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: orgId(),
    missionId: uuid('mission_id').notNull(),
    campaignId: uuid('campaign_id'),
    status: varchar('status', { length: 10 }).notNull().default('queued'),
    found: integer('found').notNull().default(0),
    fresh: integer('fresh').notNull().default(0),
    creditsMc: bigint('credits_mc', { mode: 'number' }).notNull().default(0),
    /** Journal lisible de la mission (codes, sans donnée personnelle). */
    log: text('log').array().notNull().default([]),
    startedAt: ts('started_at').notNull().defaultNow(),
    finishedAt: ts('finished_at'),
  },
  (t) => [
    index('mission_runs_mission_idx').on(t.organizationId, t.missionId, t.startedAt),
    index('mission_runs_campaign_idx').on(t.organizationId, t.campaignId),
    foreignKey({
      name: 'mission_runs_mission_fk',
      columns: [t.organizationId, t.missionId],
      foreignColumns: [missions.organizationId, missions.id],
    }).onDelete('cascade'),
    check(
      'mission_runs_status_valid',
      sql`${t.status} in ('queued', 'running', 'done', 'failed', 'skipped')`,
    ),
  ],
);

/** Décisions de la file « Aujourd'hui » et de la validation des prospects d'une mission. */
export const todayActions = pgTable(
  'today_actions',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    organizationId: orgId(),
    prospectId: uuid('prospect_id').notNull(),
    userId: uuid('user_id'),
    action: varchar('action', { length: 10 }).notNull(),
    reason: varchar('reason', { length: 200 }),
    until: ts('until'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('today_actions_prospect_idx').on(t.organizationId, t.prospectId),
    foreignKey({
      name: 'today_actions_prospect_fk',
      columns: [t.organizationId, t.prospectId],
      foreignColumns: [prospects.organizationId, prospects.id],
    }).onDelete('cascade'),
    check(
      'today_actions_action_valid',
      sql`${t.action} in ('contacted', 'snooze', 'skip', 'approved', 'rejected')`,
    ),
  ],
);

/** Tables d'enrichissement : une ligne par prospect, une colonne par enrichissement. */
export const dataTables = pgTable(
  'data_tables',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: orgId(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    name: varchar('name', { length: 120 }).notNull(),
    source: jsonb('source').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique('data_tables_org_id_unique').on(t.organizationId, t.id),
    index('data_tables_org_idx').on(t.organizationId, t.createdAt),
  ],
);

export const tableColumns = pgTable(
  'table_columns',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: orgId(),
    tableId: uuid('table_id').notNull(),
    name: varchar('name', { length: 80 }).notNull(),
    kind: varchar('kind', { length: 10 }).notNull(),
    config: jsonb('config').notNull().default({}),
    position: integer('position').notNull(),
  },
  (t) => [
    unique('table_columns_org_id_unique').on(t.organizationId, t.id),
    foreignKey({
      name: 'table_columns_table_fk',
      columns: [t.organizationId, t.tableId],
      foreignColumns: [dataTables.organizationId, dataTables.id],
    }).onDelete('cascade'),
    check('table_columns_kind_valid', sql`${t.kind} in ('field', 'cascade', 'ai', 'formula')`),
  ],
);

export const tableRows = pgTable(
  'table_rows',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: orgId(),
    tableId: uuid('table_id').notNull(),
    prospectId: uuid('prospect_id').notNull(),
    position: integer('position').notNull(),
  },
  (t) => [
    unique('table_rows_org_id_unique').on(t.organizationId, t.id),
    index('table_rows_table_idx').on(t.organizationId, t.tableId, t.position),
    foreignKey({
      name: 'table_rows_table_fk',
      columns: [t.organizationId, t.tableId],
      foreignColumns: [dataTables.organizationId, dataTables.id],
    }).onDelete('cascade'),
    // Effacement d'un prospect : ses lignes et leurs valeurs partent avec.
    foreignKey({
      name: 'table_rows_prospect_fk',
      columns: [t.organizationId, t.prospectId],
      foreignColumns: [prospects.organizationId, prospects.id],
    }).onDelete('cascade'),
  ],
);

export const tableCells = pgTable(
  'table_cells',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: orgId(),
    rowId: uuid('row_id').notNull(),
    columnId: uuid('column_id').notNull(),
    state: varchar('state', { length: 12 }).notNull().default('queued'),
    /** Valeur chiffrée par enveloppe (coordonnées possibles). */
    value: jsonb('value'),
    source: varchar('source', { length: 60 }),
    costMc: bigint('cost_mc', { mode: 'number' }).notNull().default(0),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique('table_cells_unique').on(t.organizationId, t.rowId, t.columnId),
    index('table_cells_column_idx').on(t.organizationId, t.columnId, t.state),
    foreignKey({
      name: 'table_cells_row_fk',
      columns: [t.organizationId, t.rowId],
      foreignColumns: [tableRows.organizationId, tableRows.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'table_cells_column_fk',
      columns: [t.organizationId, t.columnId],
      foreignColumns: [tableColumns.organizationId, tableColumns.id],
    }).onDelete('cascade'),
  ],
);

/** Boîtes d'envoi connectées par OAuth (jetons chiffrés par enveloppe). */
export const mailboxes = pgTable(
  'mailboxes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: orgId(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: varchar('provider', { length: 10 }).notNull(),
    email: varchar('email', { length: 320 }).notNull(),
    tokens: jsonb('tokens').notNull(),
    scopes: text('scopes').array().notNull().default([]),
    status: varchar('status', { length: 10 }).notNull().default('connected'),
    dailyLimit: integer('daily_limit').notNull().default(30),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    unique('mailboxes_user_email_unique').on(t.organizationId, t.userId, t.provider, t.email),
    check('mailboxes_provider_valid', sql`${t.provider} in ('google', 'microsoft')`),
    check('mailboxes_limit_valid', sql`${t.dailyLimit} between 1 and 200`),
  ],
);

/** État OAuth à usage unique (anti-CSRF + PKCE). */
export const oauthStates = pgTable(
  'oauth_states',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: orgId(),
    userId: uuid('user_id').notNull(),
    provider: varchar('provider', { length: 40 }).notNull(),
    stateHash: char('state_hash', { length: 64 }).notNull(),
    verifier: jsonb('verifier').notNull(),
    expiresAt: ts('expires_at').notNull(),
  },
  (t) => [unique('oauth_states_hash_unique').on(t.organizationId, t.stateHash)],
);

/** Envois validés un par un : plafond quotidien, anti-doublon, preuve. */
export const sentEmails = pgTable(
  'sent_emails',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: orgId(),
    mailboxId: uuid('mailbox_id').notNull(),
    prospectId: uuid('prospect_id').notNull(),
    userId: uuid('user_id').notNull(),
    contentHash: char('content_hash', { length: 64 }).notNull(),
    /** Empreinte de l'adresse d'envoi : le plafond suit l'adresse, pas la connexion (revue B1). */
    fromHash: char('from_hash', { length: 64 }),
    status: varchar('status', { length: 10 }).notNull().default('sending'),
    providerMessageId: varchar('provider_message_id', { length: 200 }),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('sent_emails_mailbox_idx').on(t.organizationId, t.mailboxId, t.createdAt),
    index('sent_emails_prospect_idx').on(t.organizationId, t.prospectId),
    foreignKey({
      name: 'sent_emails_prospect_fk',
      columns: [t.organizationId, t.prospectId],
      foreignColumns: [prospects.organizationId, prospects.id],
    }).onDelete('cascade'),
    check('sent_emails_status_valid', sql`${t.status} in ('sending', 'sent', 'failed')`),
  ],
);
