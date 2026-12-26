-- Custom SQL migration file, put your code below! ---- Relu à la main : purge par durée de conservation. La fonction ne renvoie QUE des identifiants
-- d'organisations qui ont peut-être des données expirées ; la suppression se fait ensuite dans
-- chaque organisation, sous RLS (withTenant).
CREATE POLICY retention_read ON prospects FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
CREATE FUNCTION app_retention_orgs() RETURNS TABLE (organization_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT DISTINCT p.organization_id FROM prospects p
     WHERE coalesce(p.delivered_at, p.created_at) < now() - interval '90 days'
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_retention_orgs() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_retention_orgs() TO scoutra_app;
