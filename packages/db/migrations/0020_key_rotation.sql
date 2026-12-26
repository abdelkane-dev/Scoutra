-- Relu à la main (audit M7) : organisations à ré-envelopper (identifiants seulement).
CREATE POLICY rewrap_read ON api_credentials FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
CREATE POLICY rewrap_read ON contacts FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
CREATE FUNCTION app_rewrap_orgs(p_version int) RETURNS TABLE (organization_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT k.organization_id FROM api_credentials k WHERE k.key_version <> p_version
    UNION
    SELECT c.organization_id FROM contacts c
     WHERE (c.value_encrypted ->> 'keyVersion')::int <> p_version
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_rewrap_orgs(int) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_rewrap_orgs(int) TO scoutra_app;
