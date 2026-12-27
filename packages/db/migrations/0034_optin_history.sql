ALTER TABLE "messaging_optins" DROP CONSTRAINT "messaging_optins_unique";--> statement-breakpoint
ALTER TABLE "messaging_optins" ADD COLUMN "recorded_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL;--> statement-breakpoint
CREATE INDEX "messaging_optins_contact_idx" ON "messaging_optins" USING btree ("organization_id","prospect_id","value_hash");--> statement-breakpoint
-- Historique des consentements : ni réécriture, ni suppression par l'application (la cascade
-- d'une fiche effacée reste possible). Seuls le retrait et le masquage de la preuve sont admis.
CREATE FUNCTION app_optins_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.given_at IS DISTINCT FROM OLD.given_at
     OR NEW.source IS DISTINCT FROM OLD.source
     OR NEW.recorded_by IS DISTINCT FROM OLD.recorded_by
     OR NEW.recorded_at IS DISTINCT FROM OLD.recorded_at
     OR NEW.prospect_id IS DISTINCT FROM OLD.prospect_id
     OR (NEW.proof IS DISTINCT FROM OLD.proof AND NEW.proof <> '[effacé]')
     OR (OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at)
  THEN
    RAISE EXCEPTION 'messaging_optins : historique en ajout seul' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER messaging_optins_append_only BEFORE UPDATE ON messaging_optins
  FOR EACH ROW EXECUTE FUNCTION app_optins_append_only();
--> statement-breakpoint
REVOKE DELETE ON messaging_optins FROM scoutra_app;
