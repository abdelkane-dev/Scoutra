import { sql } from 'drizzle-orm';
import {
  boolean,
  char,
  doublePrecision,
  index,
  integer,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  varchar,
} from 'drizzle-orm/pg-core';

/**
 * Index mondial de lieux (Overture Maps Places). Données PUBLIQUES partagées par toutes les
 * organisations : pas de `organization_id`, lecture seule pour l'application (privilège SELECT),
 * écriture réservée à l'importeur (rôle propriétaire). Licence conservée ligne par ligne.
 */
export const indexPlaces = pgTable(
  'index_places',
  {
    /** Identifiant GERS d'Overture. */
    id: varchar('id', { length: 64 }).primaryKey(),
    countryCode: char('country_code', { length: 2 }).notNull(),
    name: varchar('name', { length: 300 }).notNull(),
    nameSearch: text('name_search').notNull(),
    category: varchar('category', { length: 80 }),
    /** Catégorie principale, hiérarchie et alternatives (filtre). */
    categories: text('categories').array().notNull().default([]),
    city: varchar('city', { length: 200 }),
    citySearch: varchar('city_search', { length: 200 }),
    region: varchar('region', { length: 100 }),
    postcode: varchar('postcode', { length: 40 }),
    address: varchar('address', { length: 300 }),
    websiteDomain: varchar('website_domain', { length: 253 }),
    websites: text('websites').array().notNull().default([]),
    phones: text('phones').array().notNull().default([]),
    emails: text('emails').array().notNull().default([]),
    socials: text('socials').array().notNull().default([]),
    /** Confiance Overture en millièmes (0 à 1000) : tri stable et pagination par curseur. */
    confidence: smallint('confidence').notNull().default(0),
    lat: doublePrecision('lat'),
    lon: doublePrecision('lon'),
    licenses: text('licenses').array().notNull().default([]),
    datasets: text('datasets').array().notNull().default([]),
    release: varchar('release', { length: 20 }).notNull(),
    /** Doublon d'une autre fiche (jamais montré) ; recalculé à chaque import, traçable. */
    mergedInto: varchar('merged_into', { length: 64 }),
    mergeScore: smallint('merge_score'),
    mergeReasons: text('merge_reasons').array(),
    /** Fusion défaite à la main : plus jamais refaite. */
    mergeLocked: boolean('merge_locked').notNull().default(false),
    /** Première version où le lieu est apparu (inconnue pour les imports antérieurs). */
    firstSeenRelease: varchar('first_seen_release', { length: 20 }),
  },
  (t) => [
    index('index_places_name_trgm_idx').using('gin', sql`${t.nameSearch} gin_trgm_ops`),
    index('index_places_categories_idx').using('gin', t.categories),
    index('index_places_country_rank_idx').on(t.countryCode, t.confidence.desc(), t.id),
    index('index_places_domain_idx').on(t.websiteDomain),
    index('index_places_country_city_idx').on(t.countryCode, t.citySearch, t.confidence.desc()),
  ],
);

/** Journal des imports : couverture disponible et fraîcheur affichées à l'écran. */
export const indexImports = pgTable('index_imports', {
  countryCode: char('country_code', { length: 2 }).primaryKey(),
  release: varchar('release', { length: 20 }).notNull(),
  places: integer('places').notNull(),
  withEmail: integer('with_email').notNull(),
  withPhone: integer('with_phone').notNull(),
  withWebsite: integer('with_website').notNull(),
  /** `overture` ; `sample` pour un échantillon synthétique (jamais présenté comme réel). */
  origin: varchar('origin', { length: 20 }).notNull().default('overture'),
  importedAt: timestamp('imported_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Retraits demandés de l'index (effacement, opposition) : empreinte seulement. L'importeur les
 * respecte à chaque mise à jour ; inaccessible à l'application.
 */
export const indexExclusions = pgTable('index_exclusions', {
  /** SHA-256 de la valeur normalisée (domaine, email, téléphone ou identifiant de lieu). */
  valueHash: char('value_hash', { length: 64 }).primaryKey(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Changements entre deux versions mensuelles d'un pays : lieux apparus ou annoncés fermés. */
export const indexChanges = pgTable(
  'index_changes',
  {
    placeId: varchar('place_id', { length: 64 }).notNull(),
    countryCode: char('country_code', { length: 2 }).notNull(),
    release: varchar('release', { length: 20 }).notNull(),
    change: varchar('change', { length: 10 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.placeId, t.release, t.change] }),
    index('index_changes_country_idx').on(t.countryCode, t.release, t.change),
  ],
);
