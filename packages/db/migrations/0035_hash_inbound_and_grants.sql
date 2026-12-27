-- Anciens identifiants entrants encore en clair (un wamid encode le numéro) : empreinte, comme
-- les nouveaux. NO FORCE : sans cela le propriétaire, soumis à la RLS, ne modifierait rien.
ALTER TABLE inbound_events NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
UPDATE inbound_events SET external_id = encode(sha256(convert_to(external_id, 'UTF8')), 'hex')
  WHERE external_id !~ '^[0-9a-f]{64}$';
--> statement-breakpoint
ALTER TABLE inbound_events FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Journaux en ajout seul : seule une modification de masquage (« ••• ») du texte libre est admise.
CREATE FUNCTION app_only_redaction() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF to_jsonb(NEW) - TG_ARGV[0] IS DISTINCT FROM to_jsonb(OLD) - TG_ARGV[0]
     OR position('•••' in coalesce(to_jsonb(NEW) ->> TG_ARGV[0], '')) = 0
  THEN
    RAISE EXCEPTION 'La table % est en ajout seul', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
DROP TRIGGER prospect_activities_no_update ON prospect_activities;
--> statement-breakpoint
CREATE TRIGGER prospect_activities_no_update BEFORE UPDATE ON prospect_activities
  FOR EACH ROW EXECUTE FUNCTION app_only_redaction('payload');
--> statement-breakpoint
DROP TRIGGER export_logs_append_only ON export_logs;
--> statement-breakpoint
CREATE TRIGGER export_logs_no_update BEFORE UPDATE ON export_logs
  FOR EACH ROW EXECUTE FUNCTION app_only_redaction('name');
--> statement-breakpoint
CREATE TRIGGER export_logs_no_delete BEFORE DELETE ON export_logs
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
--> statement-breakpoint
GRANT UPDATE (payload) ON prospect_activities TO scoutra_app;
--> statement-breakpoint
GRANT UPDATE (name) ON export_logs TO scoutra_app;
--> statement-breakpoint
GRANT UPDATE (subject, message) ON support_requests TO scoutra_app;
--> statement-breakpoint
GRANT UPDATE (reason) ON today_actions TO scoutra_app;
