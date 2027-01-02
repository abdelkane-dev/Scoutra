/** Qualité des données : rebonds signalés et remboursés, échantillons de contrôle. */
import { sql } from 'drizzle-orm';
import {
  bigint,
  char,
  check,
  foreignKey,
  index,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { organizations } from './auth';
import { contactChannel, prospects } from './tenant';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const orgId = () =>
  uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' });

/**
 * Journal des rebonds (email) et faux numéros, en ajout seul. Aucune valeur en clair :
 * empreinte seulement. Une valeur ne compte qu'une fois par prospect.
 */
export const bounces = pgTable(
  'bounces',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: orgId(),
    prospectId: uuid('prospect_id').notNull(),
    channel: contactChannel('channel').notNull(),
    valueHash: char('value_hash', { length: 64 }).notNull(),
    kind: varchar('kind', { length: 12 }).notNull(),
    /** `manual` ou `connector:<id du connecteur>`. */
    source: varchar('source', { length: 40 }).notNull(),
    reportedBy: uuid('reported_by'),
    refundedMc: bigint('refunded_mc', { mode: 'number' }).notNull().default(0),
    refundStatus: varchar('refund_status', { length: 16 }).notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    unique('bounces_value_unique').on(t.organizationId, t.prospectId, t.channel, t.valueHash),
    index('bounces_org_created_idx').on(t.organizationId, t.createdAt),
    check('bounces_kind_valid', sql`${t.kind} in ('bounce', 'wrong_number')`),
    check('bounces_refund_positive', sql`${t.refundedMc} >= 0`),
    foreignKey({
      name: 'bounces_prospect_fk',
      columns: [t.organizationId, t.prospectId],
      foreignColumns: [prospects.organizationId, prospects.id],
    }).onDelete('cascade'),
  ],
);

/** Doublons écartés à la livraison (rapprochement probabiliste), pour pouvoir les expliquer. */
export const prospectMerges = pgTable(
  'prospect_merges',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: orgId(),
    keptProspectId: uuid('kept_prospect_id').notNull(),
    campaignId: uuid('campaign_id'),
    sourceCode: varchar('source_code', { length: 100 }).notNull(),
    /** Probabilité estimée, en millièmes. */
    score: smallint('score').notNull(),
    reasons: text('reasons').array().notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('prospect_merges_org_idx').on(t.organizationId, t.createdAt),
    foreignKey({
      name: 'prospect_merges_prospect_fk',
      columns: [t.organizationId, t.keptProspectId],
      foreignColumns: [prospects.organizationId, prospects.id],
    }).onDelete('cascade'),
  ],
);

/** Échantillons tirés au hasard pour mesurer l'exactitude à la main. */
export const qualitySamples = pgTable(
  'quality_samples',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: orgId(),
    createdBy: uuid('created_by'),
    size: smallint('size').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    unique('quality_samples_org_id_unique').on(t.organizationId, t.id),
    index('quality_samples_org_idx').on(t.organizationId, t.createdAt),
  ],
);

export const qualitySampleItems = pgTable(
  'quality_sample_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: orgId(),
    sampleId: uuid('sample_id').notNull(),
    prospectId: uuid('prospect_id').notNull(),
    /** `correct`, `incorrect`, `unknown` (impossible à trancher) ; null : à contrôler. */
    verdict: varchar('verdict', { length: 10 }),
    checkedBy: uuid('checked_by'),
    checkedAt: ts('checked_at'),
  },
  (t) => [
    unique('quality_sample_items_unique').on(t.organizationId, t.sampleId, t.prospectId),
    check(
      'quality_sample_items_verdict',
      sql`${t.verdict} is null or ${t.verdict} in ('correct', 'incorrect', 'unknown')`,
    ),
    foreignKey({
      name: 'quality_sample_items_sample_fk',
      columns: [t.organizationId, t.sampleId],
      foreignColumns: [qualitySamples.organizationId, qualitySamples.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'quality_sample_items_prospect_fk',
      columns: [t.organizationId, t.prospectId],
      foreignColumns: [prospects.organizationId, prospects.id],
    }).onDelete('cascade'),
  ],
);
