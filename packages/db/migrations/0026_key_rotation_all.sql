-- Relu à la main : la rotation de clé couvre toutes les colonnes chiffrées.
CREATE POLICY definer_read ON mailboxes FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
CREATE POLICY definer_read ON bulk_items FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
CREATE POLICY definer_read ON table_cells FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
CREATE POLICY definer_read ON webhooks FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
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
  $$;
