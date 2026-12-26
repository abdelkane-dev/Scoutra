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
