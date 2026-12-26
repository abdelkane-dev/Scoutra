CREATE TABLE "notification_preferences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"task_due" boolean DEFAULT false NOT NULL,
	"reply" boolean DEFAULT false NOT NULL,
	"campaign_done" boolean DEFAULT false NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_preferences_org_user_unique" UNIQUE("organization_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Relu à la main : isolation par organisation, puis deux fonctions minimales pour le worker.
ALTER TABLE notification_preferences ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE notification_preferences FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON notification_preferences FOR ALL TO scoutra_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON notification_preferences TO scoutra_app;
--> statement-breakpoint
CREATE POLICY sweeper_read ON notification_preferences FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
CREATE FUNCTION app_notification_targets() RETURNS TABLE (organization_id uuid, user_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT n.organization_id, n.user_id FROM notification_preferences n
     WHERE n.task_due OR n.reply OR n.campaign_done
  $$;
--> statement-breakpoint
-- Adresse d'un membre de l'organisation COURANTE, seulement si elle est vérifiée.
CREATE FUNCTION app_member_email(p_user uuid) RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT u.email FROM members m JOIN users u ON u.id = m.user_id
     WHERE m.organization_id = app_current_org_id() AND m.user_id = p_user
       AND u.email_verified IS TRUE
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_notification_targets(), app_member_email(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_notification_targets(), app_member_email(uuid) TO scoutra_app;
