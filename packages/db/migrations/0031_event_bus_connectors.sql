-- Relu à la main : RLS FORCE, politique et privilèges minimaux sur chaque nouvelle table.
CREATE TABLE "connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"connector" varchar(40) NOT NULL,
	"status" varchar(10) DEFAULT 'connected' NOT NULL,
	"auth" jsonb NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"events" text[] DEFAULT '{}' NOT NULL,
	"cursor" jsonb,
	"last_success_at" timestamp with time zone,
	"last_error_at" timestamp with time zone,
	"last_error_code" varchar(60),
	"failures" integer DEFAULT 0 NOT NULL,
	"open_until" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "connections_org_id_unique" UNIQUE("organization_id","id"),
	CONSTRAINT "connections_org_connector_unique" UNIQUE("organization_id","connector"),
	CONSTRAINT "connections_status_valid" CHECK ("connections"."status" in ('connected', 'error', 'expired'))
);
--> statement-breakpoint
CREATE TABLE "domain_events" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "domain_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"organization_id" uuid NOT NULL,
	"type" varchar(60) NOT NULL,
	"subject_id" uuid,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"origin" varchar(60) DEFAULT 'app' NOT NULL,
	"dedupe_key" varchar(200),
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "domain_events_org_id_unique" UNIQUE("organization_id","id"),
	CONSTRAINT "domain_events_dedupe_unique" UNIQUE("organization_id","dedupe_key")
);
--> statement-breakpoint
CREATE TABLE "event_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"event_id" bigint NOT NULL,
	"consumer" varchar(60) NOT NULL,
	"ordering_key" varchar(60) NOT NULL,
	"state" varchar(8) DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_error" varchar(100),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "event_deliveries_unique" UNIQUE("organization_id","event_id","consumer"),
	CONSTRAINT "event_deliveries_state_valid" CHECK ("event_deliveries"."state" in ('pending', 'done', 'dead'))
);
--> statement-breakpoint
CREATE TABLE "inbound_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"external_id" varchar(200) NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inbound_events_unique" UNIQUE("organization_id","connection_id","external_id")
);
--> statement-breakpoint
CREATE TABLE "messaging_optins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"prospect_id" uuid NOT NULL,
	"channel" varchar(10) DEFAULT 'whatsapp' NOT NULL,
	"value_hash" char(64) NOT NULL,
	"proof" varchar(300) NOT NULL,
	"recorded_by" uuid,
	"given_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "messaging_optins_unique" UNIQUE("organization_id","prospect_id","channel","value_hash")
);
--> statement-breakpoint
CREATE TABLE "record_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"prospect_id" uuid NOT NULL,
	"external_id" varchar(200) NOT NULL,
	"content_hash" char(64),
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "record_links_unique" UNIQUE("organization_id","connection_id","prospect_id")
);
--> statement-breakpoint
CREATE TABLE "sync_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"kind" varchar(12) NOT NULL,
	"status" varchar(10) DEFAULT 'running' NOT NULL,
	"created" integer DEFAULT 0 NOT NULL,
	"updated" integer DEFAULT 0 NOT NULL,
	"skipped" integer DEFAULT 0 NOT NULL,
	"failed" integer DEFAULT 0 NOT NULL,
	"error_code" varchar(60),
	"log" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "sync_runs_status_valid" CHECK ("sync_runs"."status" in ('running', 'success', 'partial', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "oauth_states" ALTER COLUMN "provider" SET DATA TYPE varchar(40);--> statement-breakpoint
ALTER TABLE "connections" ADD CONSTRAINT "connections_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_events" ADD CONSTRAINT "domain_events_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_deliveries" ADD CONSTRAINT "event_deliveries_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_deliveries" ADD CONSTRAINT "event_deliveries_event_fk" FOREIGN KEY ("organization_id","event_id") REFERENCES "public"."domain_events"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbound_events" ADD CONSTRAINT "inbound_events_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbound_events" ADD CONSTRAINT "inbound_events_connection_fk" FOREIGN KEY ("organization_id","connection_id") REFERENCES "public"."connections"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_optins" ADD CONSTRAINT "messaging_optins_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_optins" ADD CONSTRAINT "messaging_optins_prospect_fk" FOREIGN KEY ("organization_id","prospect_id") REFERENCES "public"."prospects"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "record_links" ADD CONSTRAINT "record_links_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "record_links" ADD CONSTRAINT "record_links_connection_fk" FOREIGN KEY ("organization_id","connection_id") REFERENCES "public"."connections"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "record_links" ADD CONSTRAINT "record_links_prospect_fk" FOREIGN KEY ("organization_id","prospect_id") REFERENCES "public"."prospects"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_runs" ADD CONSTRAINT "sync_runs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_runs" ADD CONSTRAINT "sync_runs_connection_fk" FOREIGN KEY ("organization_id","connection_id") REFERENCES "public"."connections"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "domain_events_subject_idx" ON "domain_events" USING btree ("organization_id","subject_id","id");--> statement-breakpoint
CREATE INDEX "event_deliveries_order_idx" ON "event_deliveries" USING btree ("organization_id","consumer","ordering_key","event_id");--> statement-breakpoint
CREATE INDEX "event_deliveries_due_idx" ON "event_deliveries" USING btree ("state","next_attempt_at");--> statement-breakpoint
CREATE INDEX "record_links_external_idx" ON "record_links" USING btree ("organization_id","connection_id","external_id");--> statement-breakpoint
CREATE INDEX "sync_runs_connection_idx" ON "sync_runs" USING btree ("organization_id","connection_id","started_at");
--> statement-breakpoint
ALTER TABLE domain_events ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE domain_events FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON domain_events FOR ALL TO scoutra_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
GRANT SELECT, INSERT ON domain_events TO scoutra_app;
--> statement-breakpoint
ALTER TABLE event_deliveries ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE event_deliveries FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON event_deliveries FOR ALL TO scoutra_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON event_deliveries TO scoutra_app;
--> statement-breakpoint
ALTER TABLE connections ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE connections FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON connections FOR ALL TO scoutra_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON connections TO scoutra_app;
--> statement-breakpoint
ALTER TABLE sync_runs ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE sync_runs FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON sync_runs FOR ALL TO scoutra_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON sync_runs TO scoutra_app;
--> statement-breakpoint
ALTER TABLE record_links ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE record_links FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON record_links FOR ALL TO scoutra_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON record_links TO scoutra_app;
--> statement-breakpoint
ALTER TABLE inbound_events ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE inbound_events FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON inbound_events FOR ALL TO scoutra_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
GRANT SELECT, INSERT ON inbound_events TO scoutra_app;
--> statement-breakpoint
ALTER TABLE messaging_optins ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE messaging_optins FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON messaging_optins FOR ALL TO scoutra_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON messaging_optins TO scoutra_app;
--> statement-breakpoint
DROP POLICY IF EXISTS definer_read ON event_deliveries;
--> statement-breakpoint
CREATE POLICY definer_read ON event_deliveries FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
DROP POLICY IF EXISTS definer_read ON domain_events;
--> statement-breakpoint
CREATE POLICY definer_read ON domain_events FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
DROP POLICY IF EXISTS definer_read ON connections;
--> statement-breakpoint
CREATE POLICY definer_read ON connections FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
DROP POLICY IF EXISTS definer_read ON tasks;
--> statement-breakpoint
CREATE POLICY definer_read ON tasks FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
CREATE POLICY definer_purge ON domain_events FOR DELETE TO scoutra_migrator USING (true);
--> statement-breakpoint
-- Livraisons à traiter : jamais avant une plus ancienne du même consommateur et du même prospect.
CREATE FUNCTION app_due_event_deliveries() RETURNS TABLE (organization_id uuid, delivery_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT d.organization_id, d.id FROM event_deliveries d
    WHERE d.state = 'pending' AND d.next_attempt_at <= now()
      AND NOT EXISTS (
        SELECT 1 FROM event_deliveries e
        WHERE e.organization_id = d.organization_id AND e.consumer = d.consumer
          AND e.ordering_key = d.ordering_key AND e.state = 'pending' AND e.event_id < d.event_id)
    ORDER BY d.event_id LIMIT 200
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_due_event_deliveries() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_due_event_deliveries() TO scoutra_app;
--> statement-breakpoint
-- Tâches échues pas encore annoncées (7 derniers jours : pas de rafale sur l'historique).
CREATE FUNCTION app_due_tasks() RETURNS TABLE (organization_id uuid, task_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT t.organization_id, t.id FROM tasks t
    WHERE t.status = 'open' AND t.due_at <= now() AND t.due_at > now() - interval '7 days'
      AND NOT EXISTS (SELECT 1 FROM domain_events e
        WHERE e.organization_id = t.organization_id AND e.dedupe_key = 'task.due:' || t.id)
    ORDER BY t.due_at LIMIT 200
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_due_tasks() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_due_tasks() TO scoutra_app;
--> statement-breakpoint
-- Conservation du journal : seuls les événements anciens sans livraison en attente.
CREATE FUNCTION app_purge_domain_events(p_days int) RETURNS bigint
  LANGUAGE sql VOLATILE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    WITH gone AS (
      DELETE FROM domain_events d
      WHERE d.occurred_at < now() - make_interval(days => greatest(p_days, 30))
        AND NOT EXISTS (SELECT 1 FROM event_deliveries e
          WHERE e.organization_id = d.organization_id AND e.event_id = d.id AND e.state = 'pending')
      RETURNING 1)
    SELECT count(*) FROM gone
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_purge_domain_events(int) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_purge_domain_events(int) TO scoutra_app;
--> statement-breakpoint
-- Rotation de clé : les identifiants des connexions sont repris.
CREATE OR REPLACE FUNCTION app_rewrap_orgs(p_version int) RETURNS TABLE (organization_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT k.organization_id FROM api_credentials k WHERE k.key_version <> p_version
    UNION SELECT c.organization_id FROM contacts c
      WHERE (c.value_encrypted ->> 'keyVersion')::int <> p_version
    UNION SELECT w.organization_id FROM webhooks w
      WHERE (w.secret ->> 'keyVersion')::int <> p_version
    UNION SELECT m.organization_id FROM mailboxes m
      WHERE (m.tokens ->> 'keyVersion')::int <> p_version
    UNION SELECT b.organization_id FROM bulk_items b
      WHERE (b.result ->> 'keyVersion')::int <> p_version
    UNION SELECT t.organization_id FROM table_cells t
      WHERE (t.value ->> 'keyVersion')::int <> p_version
    UNION SELECT n.organization_id FROM connections n
      WHERE (n.auth ->> 'keyVersion')::int <> p_version
  $$;
