ALTER TABLE "subscriptions" ADD COLUMN "contract_start" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "contract_end" timestamp with time zone;
--> statement-breakpoint
-- Relu à la main : attribution manuelle d'une formule (virement, facture).
-- Attribution : jamais à sa propre organisation ; plafond de 1 500 000 crédits engagés par
-- opérateur et par 24 h (distinct du plafond des octrois ponctuels).
CREATE FUNCTION app_operator_check_plan(p_operator uuid, p_org uuid, p_credits int) RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE engaged bigint;
BEGIN
  PERFORM app_require_operator(p_operator);
  PERFORM pg_advisory_xact_lock(hashtextextended('operator-plan:' || p_operator::text, 0));
  IF EXISTS (SELECT 1 FROM members WHERE organization_id = p_org AND user_id = p_operator) THEN
    RETURN 'own_organization';
  END IF;
  SELECT coalesce(sum((metadata ->> 'credits')::bigint), 0) INTO engaged FROM operator_audit_log
   WHERE operator_user_id = p_operator AND action IN ('plan.assigned', 'plan.renewed')
     AND created_at > now() - interval '24 hours';
  IF engaged + p_credits > 1500000 THEN RETURN 'daily_cap'; END IF;
  RETURN 'ok';
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_operator_check_plan(uuid, uuid, int) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_operator_check_plan(uuid, uuid, int) TO scoutra_app;
--> statement-breakpoint
-- Abonnements hors ligne dont la période mensuelle est terminée (identifiants seulement).
CREATE FUNCTION app_due_manual_renewals() RETURNS TABLE (organization_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT s.organization_id FROM subscriptions s
      JOIN organizations o ON o.id = s.organization_id
     WHERE s.provider = 'manual' AND s.status = 'active' AND s.period_end <= now()
       AND o.suspended_at IS NULL
     ORDER BY s.period_end
     LIMIT 500
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_due_manual_renewals() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_due_manual_renewals() TO scoutra_app;
