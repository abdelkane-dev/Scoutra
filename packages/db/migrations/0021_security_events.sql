-- Relu à la main (audit M3) : journal de sécurité, en ajout seul pour le rôle d'authentification.
CREATE TABLE "security_events" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "security_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"event" varchar(60) NOT NULL,
	"user_id" uuid,
	"ip_hash" char(64),
	"user_agent" varchar(300),
	"subject_hash" char(64),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "trial_used_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "security_events" ADD CONSTRAINT "security_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "security_events_user_idx" ON "security_events" USING btree ("user_id","created_at");
--> statement-breakpoint
REVOKE ALL ON security_events FROM PUBLIC;
--> statement-breakpoint
GRANT SELECT, INSERT ON security_events TO scoutra_auth;
--> statement-breakpoint
CREATE POLICY auth_audit_insert ON audit_log FOR INSERT TO scoutra_migrator WITH CHECK (true);
--> statement-breakpoint
-- Écrit UN événement d'organisation (invitation, rôle, retrait) dans son journal d'audit.
CREATE FUNCTION app_auth_audit(p_org uuid, p_actor uuid, p_action text, p_target_type text,
  p_target_id text, p_metadata jsonb) RETURNS void
  LANGUAGE sql SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    INSERT INTO audit_log (organization_id, actor_type, actor_user_id, action, target_type, target_id, metadata)
    VALUES (p_org, (CASE WHEN p_actor IS NULL THEN 'system' ELSE 'user' END)::actor_type,
            p_actor, left(p_action, 100), left(p_target_type, 100), left(p_target_id, 100), p_metadata)
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_auth_audit(uuid, uuid, text, text, text, jsonb) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_auth_audit(uuid, uuid, text, text, text, jsonb) TO scoutra_auth;
