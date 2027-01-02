CREATE TABLE "bounces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"prospect_id" uuid NOT NULL,
	"channel" "contact_channel" NOT NULL,
	"value_hash" char(64) NOT NULL,
	"kind" varchar(12) NOT NULL,
	"source" varchar(40) NOT NULL,
	"reported_by" uuid,
	"refunded_mc" bigint DEFAULT 0 NOT NULL,
	"refund_status" varchar(16) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bounces_value_unique" UNIQUE("organization_id","prospect_id","channel","value_hash"),
	CONSTRAINT "bounces_kind_valid" CHECK ("bounces"."kind" in ('bounce', 'wrong_number')),
	CONSTRAINT "bounces_refund_positive" CHECK ("bounces"."refunded_mc" >= 0)
);
--> statement-breakpoint
ALTER TABLE "bounces" ADD CONSTRAINT "bounces_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bounces" ADD CONSTRAINT "bounces_prospect_fk" FOREIGN KEY ("organization_id","prospect_id") REFERENCES "public"."prospects"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bounces_org_created_idx" ON "bounces" USING btree ("organization_id","created_at");
--> statement-breakpoint
-- Relu à la main : isolation par organisation ; journal en AJOUT SEUL (ni modification ni
-- suppression par l'application, la cascade d'une fiche effacée reste possible).
ALTER TABLE bounces ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE bounces FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON bounces FOR ALL TO scoutra_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
REVOKE ALL ON bounces FROM PUBLIC;
--> statement-breakpoint
GRANT SELECT, INSERT ON bounces TO scoutra_app;
