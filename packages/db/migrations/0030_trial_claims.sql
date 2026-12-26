CREATE TABLE "trial_claims" (
	"email_hash" char(64) PRIMARY KEY NOT NULL,
	"domain" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "trial_claims_domain_idx" ON "trial_claims" USING btree ("domain","created_at");
--> statement-breakpoint
-- Relu à la main (revue B13). Table d'identité, sans organisation : seul Better Auth y accède.
GRANT SELECT, INSERT ON trial_claims TO scoutra_auth;
--> statement-breakpoint
-- Reprise des essais déjà accordés (même normalisation que normalizeTrialEmail, @scoutra/core ;
-- le domaine repris reste complet, sans réduction au domaine enregistrable).
WITH used AS (
  SELECT split_part(split_part(lower(btrim(email)), '@', 1), '+', 1) AS local,
         rtrim(split_part(lower(btrim(email)), '@', 2), '.') AS domain,
         trial_used_at
    FROM users WHERE trial_used_at IS NOT NULL
), norm AS (
  SELECT CASE WHEN domain IN ('gmail.com', 'googlemail.com') THEN replace(local, '.', '')
              ELSE local END AS local,
         CASE WHEN domain = 'googlemail.com' THEN 'gmail.com' ELSE domain END AS domain,
         trial_used_at
    FROM used
)
INSERT INTO trial_claims (email_hash, domain, created_at)
  SELECT encode(sha256(convert_to(local || '@' || domain, 'UTF8')), 'hex'), domain, trial_used_at
    FROM norm WHERE local <> '' AND domain <> ''
  ON CONFLICT DO NOTHING;
