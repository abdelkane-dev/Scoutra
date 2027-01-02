CREATE TABLE "quality_sample_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"sample_id" uuid NOT NULL,
	"prospect_id" uuid NOT NULL,
	"verdict" varchar(10),
	"checked_by" uuid,
	"checked_at" timestamp with time zone,
	CONSTRAINT "quality_sample_items_unique" UNIQUE("organization_id","sample_id","prospect_id"),
	CONSTRAINT "quality_sample_items_verdict" CHECK ("quality_sample_items"."verdict" is null or "quality_sample_items"."verdict" in ('correct', 'incorrect', 'unknown'))
);
--> statement-breakpoint
CREATE TABLE "quality_samples" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"created_by" uuid,
	"size" smallint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quality_samples_org_id_unique" UNIQUE("organization_id","id")
);
--> statement-breakpoint
ALTER TABLE "quality_sample_items" ADD CONSTRAINT "quality_sample_items_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quality_sample_items" ADD CONSTRAINT "quality_sample_items_sample_fk" FOREIGN KEY ("organization_id","sample_id") REFERENCES "public"."quality_samples"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quality_sample_items" ADD CONSTRAINT "quality_sample_items_prospect_fk" FOREIGN KEY ("organization_id","prospect_id") REFERENCES "public"."prospects"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quality_samples" ADD CONSTRAINT "quality_samples_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "quality_samples_org_idx" ON "quality_samples" USING btree ("organization_id","created_at");
--> statement-breakpoint
-- Relu à la main : isolation par organisation.
ALTER TABLE quality_samples ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE quality_samples FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON quality_samples FOR ALL TO scoutra_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
ALTER TABLE quality_sample_items ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE quality_sample_items FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON quality_sample_items FOR ALL TO scoutra_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
REVOKE ALL ON quality_samples, quality_sample_items FROM PUBLIC;
--> statement-breakpoint
GRANT SELECT, INSERT ON quality_samples, quality_sample_items TO scoutra_app;
--> statement-breakpoint
-- Seul le verdict se modifie.
GRANT UPDATE (verdict, checked_by, checked_at) ON quality_sample_items TO scoutra_app;
--> statement-breakpoint
-- Agrégat opérateur : lecture par la seule fonction SECURITY DEFINER ci-dessous.
CREATE POLICY operator_definer ON prospects FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
CREATE POLICY operator_definer ON contacts FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
CREATE POLICY operator_definer ON bounces FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
CREATE POLICY operator_definer ON quality_sample_items FOR SELECT TO scoutra_migrator USING (true);
--> statement-breakpoint
-- Comptes par pays, sans organisation ni donnée personnelle ; les pays de moins de 20
-- coordonnées sont regroupés (« ZZ »).
CREATE FUNCTION app_operator_quality(p_operator uuid) RETURNS jsonb
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE result jsonb;
BEGIN
  PERFORM app_require_operator(p_operator);
  WITH c AS (
    SELECT p.country_code AS country,
           count(*) AS contacts,
           count(*) FILTER (WHERE k.verification_status = 'valid') AS verified,
           count(*) FILTER (WHERE k.verification_status = 'accept_all') AS probable,
           count(*) FILTER (WHERE k.verification_status IN ('invalid', 'disposable')) AS invalid
      FROM contacts k JOIN prospects p ON p.id = k.prospect_id
     WHERE p.delivered_at IS NOT NULL
     GROUP BY 1
  ),
  b AS (
    SELECT p.country_code AS country, count(*) AS bounces
      FROM bounces x JOIN prospects p ON p.id = x.prospect_id GROUP BY 1
  ),
  v AS (
    SELECT DISTINCT ON (i.organization_id, i.prospect_id) p.country_code AS country, i.verdict
      FROM quality_sample_items i JOIN prospects p ON p.id = i.prospect_id
     WHERE i.verdict IN ('correct', 'incorrect')
     ORDER BY i.organization_id, i.prospect_id, i.checked_at DESC
  ),
  s AS (
    SELECT country, count(*) AS judged, count(*) FILTER (WHERE verdict = 'correct') AS correct
      FROM v GROUP BY 1
  ),
  j AS (
    SELECT CASE WHEN c.contacts >= 20 THEN c.country ELSE 'ZZ' END AS country,
           c.contacts, c.verified, c.probable, c.invalid,
           coalesce(b.bounces, 0) AS bounces, coalesce(s.judged, 0) AS judged,
           coalesce(s.correct, 0) AS correct
      FROM c LEFT JOIN b USING (country) LEFT JOIN s USING (country)
  ),
  g AS (
    SELECT country, sum(contacts) AS contacts, sum(verified) AS verified,
           sum(probable) AS probable, sum(invalid) AS invalid, sum(bounces) AS bounces,
           sum(judged) AS judged, sum(correct) AS correct
      FROM j GROUP BY 1
  )
  SELECT coalesce(jsonb_agg(to_jsonb(g) ORDER BY g.contacts DESC), '[]'::jsonb) INTO result FROM g;
  RETURN result;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_operator_quality(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_operator_quality(uuid) TO scoutra_app;
