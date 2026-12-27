CREATE TABLE "data_migrations" (
	"name" varchar(100) PRIMARY KEY NOT NULL,
	"applied_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "event_deliveries" ADD COLUMN "secret" jsonb;
--> statement-breakpoint
-- Relu à la main. data_migrations : état global sans donnée d'organisation (pas de RLS).
GRANT SELECT, INSERT ON data_migrations TO scoutra_app;
--> statement-breakpoint
DROP POLICY IF EXISTS definer_read ON contacts;
--> statement-breakpoint
CREATE POLICY definer_read ON contacts FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
CREATE FUNCTION app_phone_contact_orgs() RETURNS TABLE (organization_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT DISTINCT c.organization_id FROM contacts c WHERE c.channel = 'phone'
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_phone_contact_orgs() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_phone_contact_orgs() TO scoutra_app;
