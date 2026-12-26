-- Relu à la main (concept v2, lot 0) : liste des organisations qui détiennent du contenu de
-- sources non stockables. Ne renvoie QUE des identifiants ; la purge se fait sous RLS.
CREATE FUNCTION app_rights_purge_orgs(p_sources text[]) RETURNS TABLE (organization_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT DISTINCT p.organization_id FROM prospects p
     WHERE p.source_codes && p_sources AND NOT (p.attributes ? 'rightsPurged')
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_rights_purge_orgs(text[]) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_rights_purge_orgs(text[]) TO scoutra_app;
