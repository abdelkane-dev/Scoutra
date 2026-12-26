-- Relu à la main : RLS FORCE, politique et privilèges minimaux sur chaque nouvelle table.
CREATE TABLE "mailboxes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"provider" varchar(10) NOT NULL,
	"email" varchar(320) NOT NULL,
	"tokens" jsonb NOT NULL,
	"scopes" text[] DEFAULT '{}' NOT NULL,
	"status" varchar(10) DEFAULT 'connected' NOT NULL,
	"daily_limit" integer DEFAULT 30 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mailboxes_user_email_unique" UNIQUE("organization_id","user_id","provider","email"),
	CONSTRAINT "mailboxes_provider_valid" CHECK ("mailboxes"."provider" in ('google', 'microsoft')),
	CONSTRAINT "mailboxes_limit_valid" CHECK ("mailboxes"."daily_limit" between 1 and 200)
);
--> statement-breakpoint
CREATE TABLE "oauth_states" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"provider" varchar(10) NOT NULL,
	"state_hash" char(64) NOT NULL,
	"verifier" jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "oauth_states_hash_unique" UNIQUE("organization_id","state_hash")
);
--> statement-breakpoint
CREATE TABLE "sent_emails" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"mailbox_id" uuid NOT NULL,
	"prospect_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"content_hash" char(64) NOT NULL,
	"status" varchar(10) DEFAULT 'sending' NOT NULL,
	"provider_message_id" varchar(200),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sent_emails_status_valid" CHECK ("sent_emails"."status" in ('sending', 'sent', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "mailboxes" ADD CONSTRAINT "mailboxes_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mailboxes" ADD CONSTRAINT "mailboxes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_states" ADD CONSTRAINT "oauth_states_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sent_emails" ADD CONSTRAINT "sent_emails_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sent_emails" ADD CONSTRAINT "sent_emails_prospect_fk" FOREIGN KEY ("organization_id","prospect_id") REFERENCES "public"."prospects"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sent_emails_mailbox_idx" ON "sent_emails" USING btree ("organization_id","mailbox_id","created_at");--> statement-breakpoint
CREATE INDEX "sent_emails_prospect_idx" ON "sent_emails" USING btree ("organization_id","prospect_id");
--> statement-breakpoint
ALTER TABLE mailboxes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE mailboxes FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON mailboxes FOR ALL TO scoutra_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON mailboxes TO scoutra_app;
--> statement-breakpoint
ALTER TABLE oauth_states ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE oauth_states FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON oauth_states FOR ALL TO scoutra_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON oauth_states TO scoutra_app;
--> statement-breakpoint
ALTER TABLE sent_emails ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE sent_emails FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON sent_emails FOR ALL TO scoutra_app
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON sent_emails TO scoutra_app;
