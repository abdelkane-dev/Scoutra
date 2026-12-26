ALTER TABLE "sent_emails" ADD COLUMN "from_hash" char(64);--> statement-breakpoint
ALTER TABLE "webhooks" ADD COLUMN "token_id" uuid;--> statement-breakpoint
CREATE INDEX "index_places_domain_idx" ON "index_places" USING btree ("website_domain");
--> statement-breakpoint
-- Relu à la main (revue du concept v2). Purge des traitements en masse (M7).
GRANT DELETE ON bulk_jobs, bulk_items TO scoutra_app;
--> statement-breakpoint
CREATE POLICY definer_read_expiry ON bulk_jobs FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
CREATE FUNCTION app_expired_bulk_orgs(p_days int) RETURNS TABLE (organization_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT DISTINCT j.organization_id FROM bulk_jobs j
     WHERE j.created_at < now() - make_interval(days => p_days)
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_expired_bulk_orgs(int) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_expired_bulk_orgs(int) TO scoutra_app;
--> statement-breakpoint
-- Membre retiré : ses boîtes d'envoi et leurs jetons sont supprimés (B2).
CREATE FUNCTION drop_member_mailboxes() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
BEGIN
  DELETE FROM mailboxes WHERE organization_id = OLD.organization_id AND user_id = OLD.user_id;
  RETURN OLD;
END
$$;
--> statement-breakpoint
CREATE POLICY definer_delete ON mailboxes FOR DELETE TO scoutra_migrator USING (true);
--> statement-breakpoint
CREATE TRIGGER members_drop_mailboxes AFTER DELETE ON members
  FOR EACH ROW EXECUTE FUNCTION drop_member_mailboxes();
--> statement-breakpoint
-- Files dues : au plus 20 éléments par organisation et par passage (B12).
CREATE OR REPLACE FUNCTION app_due_webhook_deliveries()
  RETURNS TABLE (organization_id uuid, delivery_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT x.organization_id, x.id FROM (
      SELECT d.organization_id, d.id, d.next_attempt_at,
             row_number() OVER (PARTITION BY d.organization_id ORDER BY d.next_attempt_at) AS n
        FROM webhook_deliveries d JOIN organizations o ON o.id = d.organization_id
       WHERE d.state = 'pending' AND d.next_attempt_at <= now() AND o.suspended_at IS NULL) x
     WHERE x.n <= 20 ORDER BY x.n, x.next_attempt_at LIMIT 200
  $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_due_missions() RETURNS TABLE (organization_id uuid, mission_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT x.organization_id, x.id FROM (
      SELECT m.organization_id, m.id, m.next_run_at,
             row_number() OVER (PARTITION BY m.organization_id ORDER BY m.next_run_at) AS n
        FROM missions m JOIN organizations o ON o.id = m.organization_id
       WHERE m.status = 'active' AND m.next_run_at <= now() AND o.suspended_at IS NULL) x
     WHERE x.n <= 20 ORDER BY x.n, x.next_run_at LIMIT 200
  $$;
