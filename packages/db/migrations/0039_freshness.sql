CREATE TABLE "index_changes" (
	"place_id" varchar(64) NOT NULL,
	"country_code" char(2) NOT NULL,
	"release" varchar(20) NOT NULL,
	"change" varchar(10) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "index_changes_place_id_release_change_pk" PRIMARY KEY("place_id","release","change")
);
--> statement-breakpoint
ALTER TABLE "index_places" ADD COLUMN "first_seen_release" varchar(20);--> statement-breakpoint
CREATE INDEX "index_changes_country_idx" ON "index_changes" USING btree ("country_code","release","change");
--> statement-breakpoint
-- Relu à la main : données publiques (comme l'index), lecture seule pour l'application.
REVOKE ALL ON index_changes FROM PUBLIC;
--> statement-breakpoint
GRANT SELECT ON index_changes TO scoutra_app;
