CREATE TABLE "prospect_merges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"kept_prospect_id" uuid NOT NULL,
	"campaign_id" uuid,
	"source_code" varchar(100) NOT NULL,
	"score" smallint NOT NULL,
	"reasons" text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "index_places" ADD COLUMN "merged_into" varchar(64);--> statement-breakpoint
ALTER TABLE "index_places" ADD COLUMN "merge_score" smallint;--> statement-breakpoint
ALTER TABLE "index_places" ADD COLUMN "merge_reasons" text[];--> statement-breakpoint
ALTER TABLE "index_places" ADD COLUMN "merge_locked" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "prospect_merges" ADD CONSTRAINT "prospect_merges_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prospect_merges" ADD CONSTRAINT "prospect_merges_prospect_fk" FOREIGN KEY ("organization_id","kept_prospect_id") REFERENCES "public"."prospects"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prospect_merges_org_idx" ON "prospect_merges" USING btree ("organization_id","created_at");
--> statement-breakpoint
-- Relu à la main : journal des doublons écartés (ajout seul) et recherche par nom approchant.
ALTER TABLE prospect_merges ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE prospect_merges FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON prospect_merges FOR ALL TO scoutra_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
REVOKE ALL ON prospect_merges FROM PUBLIC;
--> statement-breakpoint
GRANT SELECT, INSERT ON prospect_merges TO scoutra_app;
--> statement-breakpoint
CREATE INDEX "prospects_name_trgm_idx" ON "prospects" USING gin (lower("display_name") gin_trgm_ops);
