CREATE TABLE "operator_audit_log" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "operator_audit_log_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"operator_user_id" uuid NOT NULL,
	"action" varchar(100) NOT NULL,
	"target_organization_id" uuid,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "suspended_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "suspended_reason" text;--> statement-breakpoint
CREATE INDEX "operator_audit_log_created_idx" ON "operator_audit_log" USING btree ("created_at");
--> statement-breakpoint
-- Relu à la main : console opérateur (mode SaaS). Aucune politique n'est élargie pour scoutra_app :
-- les lectures et écritures inter-organisations passent par des fonctions SECURITY DEFINER
-- (propriétaire scoutra_migrator, search_path fixé) qui vérifient elles-mêmes l'opérateur.
ALTER TABLE operator_audit_log ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE operator_audit_log FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY operator_definer ON operator_audit_log FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
CREATE POLICY operator_definer_insert ON operator_audit_log FOR INSERT TO scoutra_migrator WITH CHECK (true);
--> statement-breakpoint
CREATE TRIGGER operator_audit_log_append_only BEFORE UPDATE OR DELETE ON operator_audit_log FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
--> statement-breakpoint
CREATE POLICY operator_definer ON organizations FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
CREATE POLICY operator_definer_update ON organizations FOR UPDATE TO scoutra_migrator USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY operator_definer ON members FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
CREATE POLICY operator_definer ON subscriptions FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
CREATE POLICY operator_definer ON credit_buckets FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
CREATE POLICY operator_definer ON credit_ledger FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
CREATE POLICY operator_definer ON credit_consumptions FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
CREATE POLICY operator_definer ON usage_events FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
CREATE POLICY operator_definer ON tenant_jobs FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
CREATE POLICY operator_definer ON campaign_events FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
CREATE POLICY operator_definer_insert ON campaign_events FOR INSERT TO scoutra_migrator WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY operator_definer_update ON campaigns FOR UPDATE TO scoutra_migrator USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY operator_definer_insert ON audit_log FOR INSERT TO scoutra_migrator WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY operator_definer ON audit_log FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
-- La suspension n'est jamais modifiable par l'application ni par le service d'authentification.
CREATE FUNCTION guard_org_suspension() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  IF current_user IN ('scoutra_auth', 'scoutra_app') THEN
    IF TG_OP = 'INSERT' AND (NEW.suspended_at IS NOT NULL OR NEW.suspended_reason IS NOT NULL) THEN
      RAISE EXCEPTION 'suspension non modifiable' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF TG_OP = 'UPDATE' AND (NEW.suspended_at IS DISTINCT FROM OLD.suspended_at
        OR NEW.suspended_reason IS DISTINCT FROM OLD.suspended_reason) THEN
      RAISE EXCEPTION 'suspension non modifiable' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER organizations_suspension_guard BEFORE INSERT OR UPDATE ON organizations FOR EACH ROW EXECUTE FUNCTION guard_org_suspension();
--> statement-breakpoint
-- Opérateur : rôle plateforme posé par CLI, 2FA activée, compte à mot de passe seul (la 2FA de
-- Better Auth ne s'applique pas aux connexions sociales). Non exécutable directement par l'app.
CREATE FUNCTION app_require_operator(p_operator uuid) RETURNS void
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM users u
     WHERE u.id = p_operator AND u.platform_role = 'operator' AND u.two_factor_enabled IS TRUE
       AND NOT EXISTS (SELECT 1 FROM accounts a WHERE a.user_id = u.id AND a.provider_id <> 'credential')
  ) THEN
    RAISE EXCEPTION 'opérateur requis' USING ERRCODE = 'insufficient_privilege';
  END IF;
END
$$;
--> statement-breakpoint
CREATE FUNCTION app_operator_record(p_operator uuid, p_action text, p_org uuid, p_metadata jsonb)
  RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
BEGIN
  PERFORM app_require_operator(p_operator);
  INSERT INTO operator_audit_log (operator_user_id, action, target_organization_id, metadata)
  VALUES (p_operator, p_action, p_org, coalesce(p_metadata, '{}'::jsonb));
END
$$;
--> statement-breakpoint
CREATE FUNCTION app_operator_organizations(p_operator uuid, p_q text, p_limit int, p_offset int)
  RETURNS jsonb
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE result jsonb;
BEGIN
  PERFORM app_require_operator(p_operator);
  WITH matched AS (
    SELECT o.* FROM organizations o
     WHERE p_q IS NULL OR position(lower(p_q) in lower(o.name)) > 0 OR o.id::text = p_q
  ), page AS (
    SELECT * FROM matched ORDER BY created_at DESC, id
     LIMIT least(greatest(p_limit, 1), 100) OFFSET greatest(p_offset, 0)
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM matched),
    'items', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'countryCode', p.country_code, 'accountType', p.account_type,
        'plan', s.plan, 'subscriptionStatus', s.status,
        'members', (SELECT count(*) FROM members m WHERE m.organization_id = p.id),
        'creditsMc', (SELECT coalesce(sum(b.remaining_mc), 0) FROM credit_buckets b
                       WHERE b.organization_id = p.id AND b.expires_at > now()),
        'used30dMc', (SELECT coalesce(sum(c.amount_mc), 0) FROM credit_consumptions c
                       WHERE c.organization_id = p.id AND c.created_at > now() - interval '30 days'),
        'delivered30d', (SELECT count(DISTINCT c.prospect_id) FROM credit_consumptions c
                       WHERE c.organization_id = p.id AND c.created_at > now() - interval '30 days'),
        'costMicroUsd30d', (SELECT coalesce(sum(e.cost_micro_usd), 0) FROM usage_events e
                       WHERE e.organization_id = p.id AND e.created_at > now() - interval '30 days'),
        'status', CASE WHEN p.suspended_at IS NULL THEN 'active' ELSE 'suspended' END,
        'suspendedAt', p.suspended_at, 'createdAt', p.created_at
      ) ORDER BY p.created_at DESC, p.id)
      FROM page p LEFT JOIN subscriptions s ON s.organization_id = p.id
    ), '[]'::jsonb)
  ) INTO result;
  RETURN result;
END
$$;
--> statement-breakpoint
CREATE FUNCTION app_operator_organization(p_operator uuid, p_org uuid) RETURNS jsonb
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE o organizations%ROWTYPE;
BEGIN
  PERFORM app_require_operator(p_operator);
  SELECT * INTO o FROM organizations WHERE id = p_org;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN jsonb_build_object(
    'id', o.id, 'name', o.name, 'countryCode', o.country_code, 'accountType', o.account_type,
    'sectors', to_jsonb(o.sectors), 'website', o.website_domain, 'createdAt', o.created_at,
    'status', CASE WHEN o.suspended_at IS NULL THEN 'active' ELSE 'suspended' END,
    'suspendedAt', o.suspended_at, 'suspendedReason', o.suspended_reason,
    'subscription', (SELECT jsonb_build_object('plan', s.plan, 'status', s.status, 'seats', s.seats,
        'periodStart', s.period_start, 'periodEnd', s.period_end)
        FROM subscriptions s WHERE s.organization_id = o.id),
    'members', (SELECT coalesce(jsonb_agg(jsonb_build_object('userId', u.id, 'name', u.name,
        'email', u.email, 'role', m.role, 'twoFactorEnabled', coalesce(u.two_factor_enabled, false))
        ORDER BY m.created_at), '[]'::jsonb)
        FROM members m JOIN users u ON u.id = m.user_id WHERE m.organization_id = o.id),
    'credits', (SELECT coalesce(jsonb_agg(jsonb_build_object('origin', b.origin,
        'remainingMc', b.remaining_mc, 'grantedMc', b.granted_mc, 'expiresAt', b.expires_at)
        ORDER BY b.expires_at), '[]'::jsonb)
        FROM credit_buckets b WHERE b.organization_id = o.id AND b.expires_at > now()
         AND b.remaining_mc > 0),
    'ledger', (SELECT coalesce(jsonb_agg(jsonb_build_object('at', l.created_at, 'deltaMc', l.delta,
        'reason', l.reason) ORDER BY l.id DESC), '[]'::jsonb)
        FROM (SELECT * FROM credit_ledger WHERE organization_id = o.id ORDER BY id DESC LIMIT 30) l),
    'campaigns', (SELECT coalesce(jsonb_object_agg(t.status, t.n), '{}'::jsonb)
        FROM (SELECT status::text AS status, count(*) AS n FROM campaigns
               WHERE organization_id = o.id GROUP BY status) t),
    'usage30d', (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', t.kind, 'provider', t.provider,
        'units', t.units, 'costMicroUsd', t.cost) ORDER BY t.cost DESC), '[]'::jsonb)
        FROM (SELECT kind, provider, sum(units) AS units, sum(cost_micro_usd) AS cost FROM usage_events
               WHERE organization_id = o.id AND created_at > now() - interval '30 days'
               GROUP BY kind, provider) t),
    'audit', (SELECT coalesce(jsonb_agg(jsonb_build_object('at', a.created_at, 'action', a.action,
        'actorType', a.actor_type) ORDER BY a.id DESC), '[]'::jsonb)
        FROM (SELECT * FROM audit_log WHERE organization_id = o.id ORDER BY id DESC LIMIT 30) a)
  );
END
$$;
--> statement-breakpoint
CREATE FUNCTION app_operator_set_suspension(p_operator uuid, p_org uuid, p_suspend boolean, p_reason text)
  RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE o organizations%ROWTYPE; paused int := 0; c record; act text;
BEGIN
  PERFORM app_require_operator(p_operator);
  IF p_reason IS NULL OR length(btrim(p_reason)) < 3 OR length(p_reason) > 500 THEN
    RAISE EXCEPTION 'motif obligatoire' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO o FROM organizations WHERE id = p_org FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF p_suspend = (o.suspended_at IS NOT NULL) THEN RETURN 'unchanged'; END IF;
  -- L'opérateur ne peut pas suspendre une organisation dont il est membre (se couper l'accès).
  IF p_suspend AND EXISTS (SELECT 1 FROM members WHERE organization_id = p_org AND user_id = p_operator) THEN
    RETURN 'own_organization';
  END IF;
  UPDATE organizations SET suspended_at = CASE WHEN p_suspend THEN now() END,
         suspended_reason = CASE WHEN p_suspend THEN btrim(p_reason) END
   WHERE id = p_org;
  IF p_suspend THEN
    FOR c IN UPDATE campaigns SET status = 'paused', updated_at = now()
              WHERE organization_id = p_org AND status = 'running' RETURNING id LOOP
      paused := paused + 1;
      INSERT INTO campaign_events (organization_id, campaign_id, type, payload)
      VALUES (p_org, c.id, 'campaign.status', jsonb_build_object('status', 'paused'));
    END LOOP;
  END IF;
  act := CASE WHEN p_suspend THEN 'operator.organization_suspended' ELSE 'operator.organization_reactivated' END;
  INSERT INTO audit_log (organization_id, actor_user_id, actor_type, action, target_type, target_id, metadata)
  VALUES (p_org, p_operator, 'user', act, 'organization', p_org::text,
          jsonb_build_object('reason', btrim(p_reason), 'pausedCampaigns', paused));
  INSERT INTO operator_audit_log (operator_user_id, action, target_organization_id, metadata)
  VALUES (p_operator, act, p_org, jsonb_build_object('reason', btrim(p_reason), 'pausedCampaigns', paused));
  RETURN 'ok';
END
$$;
--> statement-breakpoint
CREATE FUNCTION app_operator_health(p_operator uuid) RETURNS jsonb
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE queue jsonb := '[]'::jsonb;
BEGIN
  PERFORM app_require_operator(p_operator);
  -- Le schéma pg-boss est installé après les migrations : résolu à l'exécution seulement.
  IF to_regclass('pgboss.job') IS NOT NULL THEN
    EXECUTE $q$
      SELECT coalesce(jsonb_agg(jsonb_build_object('queue', name, 'state', state, 'count', n,
             'oldestAt', oldest) ORDER BY name, state), '[]'::jsonb)
        FROM (SELECT name, state::text AS state, count(*) AS n, min(created_on) AS oldest
                FROM pgboss.job WHERE created_on > now() - interval '7 days' GROUP BY name, state) t
    $q$ INTO queue;
  END IF;
  RETURN jsonb_build_object(
    'queue', queue,
    'jobErrors24h', (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'errorCode', error_code,
        'count', n, 'lastAt', last_at) ORDER BY n DESC), '[]'::jsonb)
        FROM (SELECT kind, error_code, count(*) AS n, max(updated_at) AS last_at FROM tenant_jobs
               WHERE status IN ('failed', 'retrying') AND updated_at > now() - interval '24 hours'
               GROUP BY kind, error_code ORDER BY count(*) DESC LIMIT 50) t),
    'campaigns', (SELECT coalesce(jsonb_object_agg(status, n), '{}'::jsonb)
        FROM (SELECT status::text AS status, count(*) AS n FROM campaigns GROUP BY status) t),
    'connectors24h', (SELECT coalesce(jsonb_agg(jsonb_build_object('connector', source, 'calls', calls,
        'failures', failures, 'costMicroUsd', cost) ORDER BY source), '[]'::jsonb)
        FROM (SELECT source, sum(calls) AS calls, sum(failures) AS failures, sum(cost) AS cost FROM (
                SELECT source, units AS calls, 0 AS failures, cost_micro_usd AS cost FROM usage_events
                 WHERE kind = 'connector' AND created_at > now() - interval '24 hours'
                UNION ALL
                SELECT coalesce(payload ->> 'connector', 'unknown'), 0, 1, 0 FROM campaign_events
                 WHERE type = 'campaign.warning' AND payload ->> 'code' = 'source_failed'
                   AND created_at > now() - interval '24 hours'
              ) u GROUP BY source) t),
    'aiCosts', jsonb_build_object(
      'last24hMicroUsd', (SELECT coalesce(sum(cost_micro_usd), 0) FROM usage_events
          WHERE kind = 'llm' AND created_at > now() - interval '24 hours'),
      'last30dMicroUsd', (SELECT coalesce(sum(cost_micro_usd), 0) FROM usage_events
          WHERE kind = 'llm' AND created_at > now() - interval '30 days'),
      'bySource30d', (SELECT coalesce(jsonb_agg(jsonb_build_object('provider', provider, 'source', source,
          'inputTokens', i, 'outputTokens', o, 'costMicroUsd', cost) ORDER BY cost DESC), '[]'::jsonb)
          FROM (SELECT provider, source, coalesce(sum(input_tokens), 0) AS i,
                       coalesce(sum(output_tokens), 0) AS o, sum(cost_micro_usd) AS cost
                  FROM usage_events WHERE kind = 'llm' AND created_at > now() - interval '30 days'
                 GROUP BY provider, source) t)),
    'allCosts30dMicroUsd', (SELECT coalesce(sum(cost_micro_usd), 0) FROM usage_events
        WHERE created_at > now() - interval '30 days')
  );
END
$$;
--> statement-breakpoint
CREATE FUNCTION app_operator_audit(p_operator uuid, p_before bigint, p_limit int) RETURNS jsonb
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
BEGIN
  PERFORM app_require_operator(p_operator);
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'at', t.created_at,
      'action', t.action, 'operatorUserId', t.operator_user_id, 'operator', t.name,
      'organizationId', t.target_organization_id, 'metadata', t.metadata) ORDER BY t.id DESC), '[]'::jsonb)
    FROM (SELECT l.*, u.name FROM operator_audit_log l LEFT JOIN users u ON u.id = l.operator_user_id
           WHERE p_before IS NULL OR l.id < p_before ORDER BY l.id DESC
           LIMIT least(greatest(p_limit, 1), 100)) t);
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_require_operator(uuid), app_operator_record(uuid, text, uuid, jsonb),
  app_operator_organizations(uuid, text, int, int), app_operator_organization(uuid, uuid),
  app_operator_set_suspension(uuid, uuid, boolean, text), app_operator_health(uuid),
  app_operator_audit(uuid, bigint, int) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_operator_record(uuid, text, uuid, jsonb),
  app_operator_organizations(uuid, text, int, int), app_operator_organization(uuid, uuid),
  app_operator_set_suspension(uuid, uuid, boolean, text), app_operator_health(uuid),
  app_operator_audit(uuid, bigint, int) TO scoutra_app;
--> statement-breakpoint
-- Organisations suspendues : plus aucune étape de séquence.
CREATE OR REPLACE FUNCTION app_due_enrollments() RETURNS TABLE (organization_id uuid, enrollment_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT e.organization_id, e.id FROM sequence_enrollments e
      JOIN organizations o ON o.id = e.organization_id
     WHERE e.status = 'active' AND e.next_run_at <= now() AND o.suspended_at IS NULL
     ORDER BY e.next_run_at
     LIMIT 500
  $$;
