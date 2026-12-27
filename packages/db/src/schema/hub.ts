/**
 * Bus d'événements du domaine et hub de connecteurs. Mêmes règles que tenant.ts :
 * `organization_id` partout, RLS FORCE (migrations), clés étrangères composites.
 * Les événements ne portent que des identifiants et des codes : jamais de donnée personnelle.
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  char,
  check,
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
import { organizations } from './auth';
import { prospects } from './tenant';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const orgId = () =>
  uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' });

/** Journal en ajout seul (le rôle applicatif n'a ni UPDATE ni DELETE). */
export const domainEvents = pgTable(
  'domain_events',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    organizationId: orgId(),
    type: varchar('type', { length: 60 }).notNull(),
    /** Prospect concerné : clé d'ordre des consommateurs. Sans clé étrangère (ajout seul). */
    subjectId: uuid('subject_id'),
    data: jsonb('data').notNull().default({}),
    /** `app`, `automation` ou `connector:<uuid>` (évite les boucles). */
    origin: varchar('origin', { length: 60 }).notNull().default('app'),
    dedupeKey: varchar('dedupe_key', { length: 200 }),
    occurredAt: ts('occurred_at').notNull().defaultNow(),
  },
  (t) => [
    unique('domain_events_org_id_unique').on(t.organizationId, t.id),
    unique('domain_events_dedupe_unique').on(t.organizationId, t.dedupeKey),
    index('domain_events_subject_idx').on(t.organizationId, t.subjectId, t.id),
  ],
);

/** Boîte d'envoi transactionnelle : une ligne par événement et par consommateur asynchrone. */
export const eventDeliveries = pgTable(
  'event_deliveries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: orgId(),
    eventId: bigint('event_id', { mode: 'number' }).notNull(),
    consumer: varchar('consumer', { length: 60 }).notNull(),
    orderingKey: varchar('ordering_key', { length: 60 }).notNull(),
    state: varchar('state', { length: 8 }).notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: ts('next_attempt_at').notNull().defaultNow(),
    lastError: varchar('last_error', { length: 100 }),
    /** Enveloppes chiffrées nécessaires au traitement (retrait chez un outil), puis effacées. */
    secret: jsonb('secret'),
    createdAt: ts('created_at').notNull().defaultNow(),
    finishedAt: ts('finished_at'),
  },
  (t) => [
    unique('event_deliveries_unique').on(t.organizationId, t.eventId, t.consumer),
    index('event_deliveries_order_idx').on(t.organizationId, t.consumer, t.orderingKey, t.eventId),
    index('event_deliveries_due_idx').on(t.state, t.nextAttemptAt),
    foreignKey({
      name: 'event_deliveries_event_fk',
      columns: [t.organizationId, t.eventId],
      foreignColumns: [domainEvents.organizationId, domainEvents.id],
    }).onDelete('cascade'),
    check('event_deliveries_state_valid', sql`${t.state} in ('pending', 'done', 'dead')`),
  ],
);

/** Connexion d'une organisation à un outil externe. Secrets chiffrés (AAD org + connecteur). */
export const connections = pgTable(
  'connections',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: orgId(),
    connector: varchar('connector', { length: 40 }).notNull(),
    status: varchar('status', { length: 10 }).notNull().default('connected'),
    /** Identifiants chiffrés par enveloppe. */
    auth: jsonb('auth').notNull(),
    /** Réglages non secrets (liste cible, mappage, envoi automatique…). */
    config: jsonb('config').notNull().default({}),
    /** Événements du bus auxquels la connexion est abonnée. */
    events: text('events').array().notNull().default([]),
    cursor: jsonb('cursor'),
    lastSuccessAt: ts('last_success_at'),
    lastErrorAt: ts('last_error_at'),
    lastErrorCode: varchar('last_error_code', { length: 60 }),
    /** Disjoncteur : échecs consécutifs et fin de coupure. */
    failures: integer('failures').notNull().default(0),
    openUntil: ts('open_until'),
    createdBy: uuid('created_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique('connections_org_id_unique').on(t.organizationId, t.id),
    unique('connections_org_connector_unique').on(t.organizationId, t.connector),
    check('connections_status_valid', sql`${t.status} in ('connected', 'error', 'expired')`),
  ],
);

/** Journal des exécutions (synchronisation, envoi, réception). */
export const syncRuns = pgTable(
  'sync_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: orgId(),
    connectionId: uuid('connection_id').notNull(),
    kind: varchar('kind', { length: 12 }).notNull(),
    status: varchar('status', { length: 10 }).notNull().default('running'),
    created: integer('created').notNull().default(0),
    updated: integer('updated').notNull().default(0),
    skipped: integer('skipped').notNull().default(0),
    failed: integer('failed').notNull().default(0),
    errorCode: varchar('error_code', { length: 60 }),
    /** Entrées `{ref, action, code}` : identifiants et codes seulement. */
    log: jsonb('log').notNull().default([]),
    startedAt: ts('started_at').notNull().defaultNow(),
    finishedAt: ts('finished_at'),
  },
  (t) => [
    index('sync_runs_connection_idx').on(t.organizationId, t.connectionId, t.startedAt),
    foreignKey({
      name: 'sync_runs_connection_fk',
      columns: [t.organizationId, t.connectionId],
      foreignColumns: [connections.organizationId, connections.id],
    }).onDelete('cascade'),
    check(
      'sync_runs_status_valid',
      sql`${t.status} in ('running', 'success', 'partial', 'failed')`,
    ),
  ],
);

/** Lien prospect ↔ enregistrement externe : déduplication, idempotence, conflits. */
export const recordLinks = pgTable(
  'record_links',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: orgId(),
    connectionId: uuid('connection_id').notNull(),
    prospectId: uuid('prospect_id').notNull(),
    externalId: varchar('external_id', { length: 200 }).notNull(),
    /** Empreinte du dernier contenu envoyé : inchangé = rien à refaire. */
    contentHash: char('content_hash', { length: 64 }),
    syncedAt: ts('synced_at').notNull().defaultNow(),
  },
  (t) => [
    unique('record_links_unique').on(t.organizationId, t.connectionId, t.prospectId),
    index('record_links_external_idx').on(t.organizationId, t.connectionId, t.externalId),
    foreignKey({
      name: 'record_links_connection_fk',
      columns: [t.organizationId, t.connectionId],
      foreignColumns: [connections.organizationId, connections.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'record_links_prospect_fk',
      columns: [t.organizationId, t.prospectId],
      foreignColumns: [prospects.organizationId, prospects.id],
    }).onDelete('cascade'),
  ],
);

/** Migrations de données applicatives (hors organisation) déjà passées. */
export const dataMigrations = pgTable('data_migrations', {
  name: varchar('name', { length: 100 }).primaryKey(),
  appliedAt: ts('applied_at').notNull().defaultNow(),
});

/** Messages reçus des fournisseurs : un identifiant n'est traité qu'une fois. */
export const inboundEvents = pgTable(
  'inbound_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: orgId(),
    connectionId: uuid('connection_id').notNull(),
    externalId: varchar('external_id', { length: 200 }).notNull(),
    receivedAt: ts('received_at').notNull().defaultNow(),
  },
  (t) => [
    unique('inbound_events_unique').on(t.organizationId, t.connectionId, t.externalId),
    foreignKey({
      name: 'inbound_events_connection_fk',
      columns: [t.organizationId, t.connectionId],
      foreignColumns: [connections.organizationId, connections.id],
    }).onDelete('cascade'),
  ],
);

/** Consentement préalable à une messagerie (WhatsApp) : preuve et retrait. */
export const messagingOptins = pgTable(
  'messaging_optins',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: orgId(),
    prospectId: uuid('prospect_id').notNull(),
    channel: varchar('channel', { length: 10 }).notNull().default('whatsapp'),
    /** Empreinte HMAC du numéro : sert au retrait (« STOP ») sans stocker le numéro. */
    valueHash: char('value_hash', { length: 64 }).notNull(),
    proof: varchar('proof', { length: 300 }).notNull(),
    /** Comment le consentement a été recueilli (formulaire, écrit, oral…). */
    source: varchar('source', { length: 12 }).notNull().default('other'),
    recordedBy: uuid('recorded_by'),
    givenAt: ts('given_at').notNull(),
    revokedAt: ts('revoked_at'),
    /** Date de saisie par le serveur : la ligne la plus récente fait foi. Historique en ajout seul. */
    recordedAt: ts('recorded_at')
      .notNull()
      .default(sql`clock_timestamp()`),
  },
  (t) => [
    index('messaging_optins_contact_idx').on(t.organizationId, t.prospectId, t.valueHash),
    foreignKey({
      name: 'messaging_optins_prospect_fk',
      columns: [t.organizationId, t.prospectId],
      foreignColumns: [prospects.organizationId, prospects.id],
    }).onDelete('cascade'),
  ],
);
