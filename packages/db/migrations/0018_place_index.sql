-- Relu à la main (concept v2, lot 1) : index public Overture, partagé en LECTURE SEULE.
-- pg_trgm est une extension « de confiance » : le propriétaire de la base peut la créer.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
--> statement-breakpoint
CREATE TABLE "index_exclusions" (
	"value_hash" char(64) PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "index_imports" (
	"country_code" char(2) PRIMARY KEY NOT NULL,
	"release" varchar(20) NOT NULL,
	"places" integer NOT NULL,
	"with_email" integer NOT NULL,
	"with_phone" integer NOT NULL,
	"with_website" integer NOT NULL,
	"origin" varchar(20) DEFAULT 'overture' NOT NULL,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "index_places" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"country_code" char(2) NOT NULL,
	"name" varchar(300) NOT NULL,
	"name_search" text NOT NULL,
	"category" varchar(80),
	"categories" text[] DEFAULT '{}' NOT NULL,
	"city" varchar(200),
	"city_search" varchar(200),
	"region" varchar(100),
	"postcode" varchar(40),
	"address" varchar(300),
	"website_domain" varchar(253),
	"websites" text[] DEFAULT '{}' NOT NULL,
	"phones" text[] DEFAULT '{}' NOT NULL,
	"emails" text[] DEFAULT '{}' NOT NULL,
	"socials" text[] DEFAULT '{}' NOT NULL,
	"confidence" smallint DEFAULT 0 NOT NULL,
	"lat" double precision,
	"lon" double precision,
	"licenses" text[] DEFAULT '{}' NOT NULL,
	"datasets" text[] DEFAULT '{}' NOT NULL,
	"release" varchar(20) NOT NULL
);
--> statement-breakpoint
CREATE INDEX "index_places_name_trgm_idx" ON "index_places" USING gin ("name_search" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "index_places_categories_idx" ON "index_places" USING gin ("categories");--> statement-breakpoint
CREATE INDEX "index_places_country_rank_idx" ON "index_places" USING btree ("country_code","confidence" DESC NULLS LAST,"id");--> statement-breakpoint
CREATE INDEX "index_places_country_city_idx" ON "index_places" USING btree ("country_code","city_search","confidence" DESC NULLS LAST);
--> statement-breakpoint
REVOKE ALL ON index_places, index_imports, index_exclusions FROM PUBLIC;
--> statement-breakpoint
GRANT SELECT ON index_places, index_imports TO scoutra_app;
