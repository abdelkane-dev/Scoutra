-- Relu à la main : RLS FORCE, politique et privilèges minimaux sur chaque nouvelle table.
CREATE TABLE "mission_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"mission_id" uuid NOT NULL,
	"campaign_id" uuid,
	"status" varchar(10) DEFAULT 'queued' NOT NULL,
	"found" integer DEFAULT 0 NOT NULL,
	"fresh" integer DEFAULT 0 NOT NULL,
	"credits_mc" bigint DEFAULT 0 NOT NULL,
	"log" text[] DEFAULT '{}' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "mission_runs_status_valid" CHECK ("mission_runs"."status" in ('queued', 'running', 'done', 'failed', 'skipped'))
);
--> statement-breakpoint
CREATE TABLE "missions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"created_by" uuid,
	"name" varchar(200) NOT NULL,
	"objective" varchar(2000) NOT NULL,
	"countries" text[] NOT NULL,
	"target" jsonb,
	"cadence" varchar(10) DEFAULT 'daily' NOT NULL,
	"status" varchar(16) DEFAULT 'active' NOT NULL,
	"credit_cap" integer NOT NULL,
	"consumed_mc" bigint DEFAULT 0 NOT NULL,
	"per_run" integer DEFAULT 20 NOT NULL,
	"validate_prospects" boolean DEFAULT false NOT NULL,
	"pause_when_idle" boolean DEFAULT true NOT NULL,
	"alert_email" boolean DEFAULT false NOT NULL,
	"next_run_at" timestamp with time zone,
	"last_run_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "missions_org_id_unique" UNIQUE("organization_id","id"),
	CONSTRAINT "missions_cadence_valid" CHECK ("missions"."cadence" in ('daily', 'weekdays', 'weekly', 'manual')),
	CONSTRAINT "missions_status_valid" CHECK ("missions"."status" in ('draft', 'active', 'paused', 'stopped', 'budget_reached')),
	CONSTRAINT "missions_budget_valid" CHECK ("missions"."credit_cap" > 0 and "missions"."per_run" > 0)
);
--> statement-breakpoint
CREATE TABLE "today_actions" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "today_actions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"organization_id" uuid NOT NULL,
	"prospect_id" uuid NOT NULL,
	"user_id" uuid,
	"action" varchar(10) NOT NULL,
	"reason" varchar(200),
	"until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "today_actions_action_valid" CHECK ("today_actions"."action" in ('contacted', 'snooze', 'skip', 'approved', 'rejected'))
);
--> statement-breakpoint
ALTER TABLE "mission_runs" ADD CONSTRAINT "mission_runs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_runs" ADD CONSTRAINT "mission_runs_mission_fk" FOREIGN KEY ("organization_id","mission_id") REFERENCES "public"."missions"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "missions" ADD CONSTRAINT "missions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "missions" ADD CONSTRAINT "missions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "today_actions" ADD CONSTRAINT "today_actions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "today_actions" ADD CONSTRAINT "today_actions_prospect_fk" FOREIGN KEY ("organization_id","prospect_id") REFERENCES "public"."prospects"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mission_runs_mission_idx" ON "mission_runs" USING btree ("organization_id","mission_id","started_at");--> statement-breakpoint
CREATE INDEX "mission_runs_campaign_idx" ON "mission_runs" USING btree ("organization_id","campaign_id");--> statement-breakpoint
CREATE INDEX "missions_org_idx" ON "missions" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "today_actions_prospect_idx" ON "today_actions" USING btree ("organization_id","prospect_id");
--> statement-breakpoint
ALTER TABLE missions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE missions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON missions FOR ALL TO scoutra_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON missions TO scoutra_app;
--> statement-breakpoint
ALTER TABLE mission_runs ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE mission_runs FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON mission_runs FOR ALL TO scoutra_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON mission_runs TO scoutra_app;
--> statement-breakpoint
ALTER TABLE today_actions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE today_actions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON today_actions FOR ALL TO scoutra_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
GRANT SELECT, INSERT ON today_actions TO scoutra_app;
--> statement-breakpoint
GRANT USAGE ON SEQUENCE today_actions_id_seq TO scoutra_app;
--> statement-breakpoint
CREATE POLICY definer_read ON missions FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
CREATE FUNCTION app_due_missions() RETURNS TABLE (organization_id uuid, mission_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT m.organization_id, m.id FROM missions m
      JOIN organizations o ON o.id = m.organization_id
     WHERE m.status = 'active' AND m.next_run_at <= now() AND o.suspended_at IS NULL
     ORDER BY m.next_run_at LIMIT 200
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_due_missions() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_due_missions() TO scoutra_app;
