ALTER TABLE "sessions" ADD COLUMN "mfa_verified_at" timestamp with time zone;--> statement-breakpoint
-- Relu à la main (revue opérateur) : activer la 2FA révoque toutes les sessions déjà ouvertes.
CREATE FUNCTION revoke_sessions_on_two_factor() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  DELETE FROM sessions WHERE user_id = NEW.id;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER users_two_factor_revoke AFTER UPDATE OF two_factor_enabled ON users FOR EACH ROW
  WHEN (NEW.two_factor_enabled IS TRUE AND OLD.two_factor_enabled IS NOT TRUE)
  EXECUTE FUNCTION revoke_sessions_on_two_factor();
--> statement-breakpoint
-- Octroi opérateur : jamais à sa propre organisation, plafond de 200 000 crédits par 24 h.
CREATE FUNCTION app_operator_check_grant(p_operator uuid, p_org uuid, p_credits int) RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE granted bigint;
BEGIN
  PERFORM app_require_operator(p_operator);
  PERFORM pg_advisory_xact_lock(hashtextextended('operator-grant:' || p_operator::text, 0));
  IF EXISTS (SELECT 1 FROM members WHERE organization_id = p_org AND user_id = p_operator) THEN
    RETURN 'own_organization';
  END IF;
  SELECT coalesce(sum((metadata ->> 'credits')::bigint), 0) INTO granted FROM operator_audit_log
   WHERE operator_user_id = p_operator AND action = 'credits.granted'
     AND metadata ->> 'applied' = 'true' AND created_at > now() - interval '24 hours';
  IF granted + p_credits > 200000 THEN RETURN 'daily_cap'; END IF;
  RETURN 'ok';
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_operator_check_grant(uuid, uuid, int) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_operator_check_grant(uuid, uuid, int) TO scoutra_app;
--> statement-breakpoint
-- Organisations suspendues : plus de relance de clôture par le balayage.
CREATE OR REPLACE FUNCTION app_stale_campaigns() RETURNS TABLE (organization_id uuid, campaign_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT c.organization_id, c.id FROM campaigns c
      JOIN organizations o ON o.id = c.organization_id
     WHERE c.status IN ('running', 'cancelling') AND o.suspended_at IS NULL
       AND c.updated_at < now() - interval '5 minutes'
     ORDER BY c.updated_at
     LIMIT 500
  $$;
