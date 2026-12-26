ALTER TABLE "subscriptions" DROP CONSTRAINT "subscriptions_plan_valid";--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_plan_valid" CHECK ("subscriptions"."plan" in ('research', 'pipeline', 'api_scale', 'api_volume'));
--> statement-breakpoint
-- Relu à la main : « organisation en offre gratuite » (plus de 30 jours, sans abonnement actif),
-- seule information de facturation visible du service d'authentification.
CREATE POLICY definer_read_free ON subscriptions FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
CREATE FUNCTION app_org_is_free(p_org uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT EXISTS (SELECT 1 FROM organizations o WHERE o.id = p_org
                    AND o.created_at < now() - interval '30 days')
       AND NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.organization_id = p_org
                        AND s.status IN ('active', 'trialing', 'past_due'))
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_org_is_free(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_org_is_free(uuid) TO scoutra_auth;
