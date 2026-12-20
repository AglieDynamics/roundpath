ALTER TYPE "public"."message_author" ADD VALUE 'investor' BEFORE 'reviewer';--> statement-breakpoint
ALTER TABLE "workspace_invites" DROP CONSTRAINT "workspace_invites_invited_by_user_id_fk";
--> statement-breakpoint
ALTER TABLE "workspaces" DROP CONSTRAINT "workspaces_created_by_user_id_fk";
--> statement-breakpoint
DROP INDEX "outcomes_investor_idx";--> statement-breakpoint
ALTER TABLE "workspace_invites" ALTER COLUMN "invited_by" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "workspaces" ALTER COLUMN "created_by" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "outcomes" ADD COLUMN "contributor_key" text;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "scorecard_to_founder" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "integration_connections" ADD COLUMN "match_addresses" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_invites" ADD CONSTRAINT "workspace_invites_invited_by_user_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "workspaces_directory_investor_idx" ON "workspaces" USING btree ("directory_investor_id") WHERE "workspaces"."directory_investor_id" is not null;--> statement-breakpoint
CREATE INDEX "outcomes_investor_idx" ON "outcomes" USING btree ("investor_id","kind","created_at");