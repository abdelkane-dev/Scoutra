-- Relu à la main : RLS FORCE, politique et privilèges minimaux sur chaque nouvelle table.
CREATE TABLE "data_tables" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"created_by" uuid,
	"name" varchar(120) NOT NULL,
	"source" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "data_tables_org_id_unique" UNIQUE("organization_id","id")
);
--> statement-breakpoint
CREATE TABLE "table_cells" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"row_id" uuid NOT NULL,
	"column_id" uuid NOT NULL,
	"state" varchar(12) DEFAULT 'queued' NOT NULL,
	"value" jsonb,
	"source" varchar(60),
	"cost_mc" bigint DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "table_cells_unique" UNIQUE("organization_id","row_id","column_id")
);
--> statement-breakpoint
CREATE TABLE "table_columns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"table_id" uuid NOT NULL,
	"name" varchar(80) NOT NULL,
	"kind" varchar(10) NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "table_columns_org_id_unique" UNIQUE("organization_id","id"),
	CONSTRAINT "table_columns_kind_valid" CHECK ("table_columns"."kind" in ('field', 'cascade', 'ai', 'formula'))
);
--> statement-breakpoint
CREATE TABLE "table_rows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"table_id" uuid NOT NULL,
	"prospect_id" uuid NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "table_rows_org_id_unique" UNIQUE("organization_id","id")
);
--> statement-breakpoint
ALTER TABLE "data_tables" ADD CONSTRAINT "data_tables_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_tables" ADD CONSTRAINT "data_tables_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "table_cells" ADD CONSTRAINT "table_cells_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "table_cells" ADD CONSTRAINT "table_cells_row_fk" FOREIGN KEY ("organization_id","row_id") REFERENCES "public"."table_rows"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "table_cells" ADD CONSTRAINT "table_cells_column_fk" FOREIGN KEY ("organization_id","column_id") REFERENCES "public"."table_columns"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "table_columns" ADD CONSTRAINT "table_columns_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "table_columns" ADD CONSTRAINT "table_columns_table_fk" FOREIGN KEY ("organization_id","table_id") REFERENCES "public"."data_tables"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "table_rows" ADD CONSTRAINT "table_rows_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "table_rows" ADD CONSTRAINT "table_rows_table_fk" FOREIGN KEY ("organization_id","table_id") REFERENCES "public"."data_tables"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "table_rows" ADD CONSTRAINT "table_rows_prospect_fk" FOREIGN KEY ("organization_id","prospect_id") REFERENCES "public"."prospects"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "data_tables_org_idx" ON "data_tables" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "table_cells_column_idx" ON "table_cells" USING btree ("organization_id","column_id","state");--> statement-breakpoint
CREATE INDEX "table_rows_table_idx" ON "table_rows" USING btree ("organization_id","table_id","position");
--> statement-breakpoint
ALTER TABLE data_tables ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE data_tables FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON data_tables FOR ALL TO scoutra_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON data_tables TO scoutra_app;
--> statement-breakpoint
ALTER TABLE table_columns ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE table_columns FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON table_columns FOR ALL TO scoutra_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON table_columns TO scoutra_app;
--> statement-breakpoint
ALTER TABLE table_rows ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE table_rows FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON table_rows FOR ALL TO scoutra_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON table_rows TO scoutra_app;
--> statement-breakpoint
ALTER TABLE table_cells ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE table_cells FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON table_cells FOR ALL TO scoutra_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON table_cells TO scoutra_app;
