CREATE TYPE "public"."integration_provider" AS ENUM('google', 'microsoft', 'hubspot');--> statement-breakpoint
CREATE TYPE "public"."integration_status" AS ENUM('active', 'needs_reconnect', 'disconnected');--> statement-breakpoint
CREATE TABLE "integration_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"provider" "integration_provider" NOT NULL,
	"account_id" text NOT NULL,
	"account_label" text,
	"scopes" text[] DEFAULT '{}' NOT NULL,
	"access_token_enc" text NOT NULL,
	"refresh_token_enc" text,
	"expires_at" timestamp with time zone,
	"status" "integration_status" DEFAULT 'active' NOT NULL,
	"last_error" text,
	"sync_cursor" jsonb,
	"last_synced_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "integration_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"connection_id" uuid NOT NULL,
	"local_type" text NOT NULL,
	"local_id" text NOT NULL,
	"remote_type" text NOT NULL,
	"remote_id" text NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "review_order_id" uuid;--> statement-breakpoint
ALTER TABLE "integration_connections" ADD CONSTRAINT "integration_connections_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration_connections" ADD CONSTRAINT "integration_connections_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration_records" ADD CONSTRAINT "integration_records_connection_id_integration_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."integration_connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "integration_connections_owner_idx" ON "integration_connections" USING btree ("workspace_id","user_id","provider");--> statement-breakpoint
CREATE UNIQUE INDEX "integration_records_local_idx" ON "integration_records" USING btree ("connection_id","local_type","local_id","remote_type");--> statement-breakpoint
CREATE INDEX "integration_records_remote_idx" ON "integration_records" USING btree ("connection_id","remote_type","remote_id");