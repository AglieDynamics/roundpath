CREATE TYPE "public"."actor_type" AS ENUM('user', 'staff', 'api_key', 'ai', 'system', 'public');--> statement-breakpoint
CREATE TYPE "public"."api_key_env" AS ENUM('live', 'test');--> statement-breakpoint
CREATE TYPE "public"."application_channel" AS ENUM('form', 'api', 'intro');--> statement-breakpoint
CREATE TYPE "public"."application_status" AS ENUM('new', 'screening', 'diligence', 'more_info_requested', 'passed', 'invested');--> statement-breakpoint
CREATE TYPE "public"."billing_interval" AS ENUM('month', 'year');--> statement-breakpoint
CREATE TYPE "public"."cash_flow_kind" AS ENUM('capital_call', 'distribution', 'investment', 'proceeds', 'management_fee', 'expense');--> statement-breakpoint
CREATE TYPE "public"."cash_flow_status" AS ENUM('scheduled', 'called', 'settled');--> statement-breakpoint
CREATE TYPE "public"."company_stage" AS ENUM('pre_seed', 'seed', 'series_a', 'series_b', 'series_c_plus', 'growth');--> statement-breakpoint
CREATE TYPE "public"."data_room_folder_kind" AS ENUM('financials', 'legal', 'cap_table', 'product', 'other');--> statement-breakpoint
CREATE TYPE "public"."deal_source" AS ENUM('roundpath_intro', 'pitch_form', 'api', 'sourcing', 'warm_intro', 'event', 'outbound', 'manual');--> statement-breakpoint
CREATE TYPE "public"."deal_stage" AS ENUM('inbound', 'screening', 'diligence', 'ic', 'term_sheet', 'closed', 'passed');--> statement-breakpoint
CREATE TYPE "public"."delivery_status" AS ENUM('pending', 'succeeded', 'failed');--> statement-breakpoint
CREATE TYPE "public"."eval_tier" AS ENUM('snapshot', 'pro', 'premium');--> statement-breakpoint
CREATE TYPE "public"."file_purpose" AS ENUM('deck', 'data_room', 'order_input', 'order_evidence', 'review_working', 'deal_document', 'application_deck', 'report_pdf', 'lp_document', 'logo', 'export');--> statement-breakpoint
CREATE TYPE "public"."file_status" AS ENUM('pending', 'ready', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."gate_id" AS ENUM('G1', 'G2', 'G3', 'G4', 'G5', 'G6');--> statement-breakpoint
CREATE TYPE "public"."gate_status" AS ENUM('pending', 'signed', 'sent_back');--> statement-breakpoint
CREATE TYPE "public"."instrument" AS ENUM('equity', 'safe', 'convertible', 'token', 'other');--> statement-breakpoint
CREATE TYPE "public"."job_status" AS ENUM('queued', 'running', 'done', 'failed');--> statement-breakpoint
CREATE TYPE "public"."lp_kind" AS ENUM('individual', 'institution', 'family_office', 'fund_of_funds');--> statement-breakpoint
CREATE TYPE "public"."mark_method" AS ENUM('cost', 'last_priced_round', 'revenue_multiple', 'written_down', 'exited', 'other');--> statement-breakpoint
CREATE TYPE "public"."member_role" AS ENUM('owner', 'member', 'viewer');--> statement-breakpoint
CREATE TYPE "public"."message_author" AS ENUM('founder', 'reviewer', 'system');--> statement-breakpoint
CREATE TYPE "public"."order_source" AS ENUM('founder', 'inbound_application', 'deal');--> statement-breakpoint
CREATE TYPE "public"."order_state" AS ENUM('ordered', 'ai_draft', 'in_review', 'questions', 'released', 'shared', 'withdrawn', 'failed');--> statement-breakpoint
CREATE TYPE "public"."outcome_kind" AS ENUM('reply', 'no_reply', 'meeting', 'pass', 'investment');--> statement-breakpoint
CREATE TYPE "public"."outcome_source" AS ENUM('raise', 'portfolio', 'application');--> statement-breakpoint
CREATE TYPE "public"."outreach_kind" AS ENUM('email', 'call', 'meeting', 'intro', 'deck_sent', 'follow_up', 'note');--> statement-breakpoint
CREATE TYPE "public"."outreach_source" AS ENUM('manual', 'gmail', 'outlook');--> statement-breakpoint
CREATE TYPE "public"."plan" AS ENUM('free', 'founder_pro', 'investor_pro', 'investor_fund');--> statement-breakpoint
CREATE TYPE "public"."position_status" AS ENUM('active', 'converted', 'exited', 'written_off');--> statement-breakpoint
CREATE TYPE "public"."raise_stage" AS ENUM('target', 'intro_requested', 'deck_sent', 'meeting', 'diligence', 'term_sheet', 'committed', 'passed');--> statement-breakpoint
CREATE TYPE "public"."report_kind" AS ENUM('quarterly_letter', 'capital_account');--> statement-breakpoint
CREATE TYPE "public"."scoring_status" AS ENUM('pending', 'scoring', 'scored', 'failed');--> statement-breakpoint
CREATE TYPE "public"."staff_role" AS ENUM('analyst', 'financial_modeller', 'valuation_lead', 'partner');--> statement-breakpoint
CREATE TYPE "public"."submission_channel" AS ENUM('email', 'warm_intro', 'fund_portal', 'accelerator', 'roundpath_form', 'event', 'other');--> statement-breakpoint
CREATE TYPE "public"."submission_status" AS ENUM('submitted', 'opened', 'replied', 'meeting', 'passed', 'no_response');--> statement-breakpoint
CREATE TYPE "public"."subscription_status" AS ENUM('none', 'trialing', 'active', 'past_due', 'canceled');--> statement-breakpoint
CREATE TYPE "public"."vehicle_kind" AS ENUM('fund', 'spv', 'syndicate', 'personal');--> statement-breakpoint
CREATE TYPE "public"."workspace_kind" AS ENUM('founder', 'investor');--> statement-breakpoint
CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "two_factor" (
	"id" text PRIMARY KEY NOT NULL,
	"secret" text NOT NULL,
	"backup_codes" text NOT NULL,
	"user_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"two_factor_enabled" boolean DEFAULT false,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"workspace_id" uuid,
	"actor_type" "actor_type" NOT NULL,
	"actor_id" text,
	"action" text NOT NULL,
	"target_type" text,
	"target_id" text,
	"meta" jsonb,
	"ip" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "demo_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid,
	"user_id" text,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"firm" text NOT NULL,
	"aum_band" text,
	"message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"handled_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid,
	"purpose" "file_purpose" NOT NULL,
	"storage_key" text NOT NULL,
	"filename" text NOT NULL,
	"content_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"sha256" text,
	"page_count" integer,
	"status" "file_status" DEFAULT 'pending' NOT NULL,
	"reject_reason" text,
	"uploaded_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "files_storage_key_unique" UNIQUE("storage_key")
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"status" "job_status" DEFAULT 'queued' NOT NULL,
	"run_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 5 NOT NULL,
	"locked_until" timestamp with time zone,
	"last_error" text,
	"dedupe_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "rate_limits" (
	"key" text NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "rate_limits_key_window_start_pk" PRIMARY KEY("key","window_start")
);
--> statement-breakpoint
CREATE TABLE "staff_members" (
	"user_id" text PRIMARY KEY NOT NULL,
	"role" "staff_role" NOT NULL,
	"is_lead" boolean DEFAULT false NOT NULL,
	"freelance" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subscriptions" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"plan" "plan" DEFAULT 'free' NOT NULL,
	"status" "subscription_status" DEFAULT 'none' NOT NULL,
	"interval" "billing_interval",
	"seats" integer DEFAULT 1 NOT NULL,
	"trial_plan" "plan",
	"trial_ends_at" timestamp with time zone,
	"trial_used_at" timestamp with time zone,
	"current_period_end" timestamp with time zone,
	"cancel_at_period_end" boolean DEFAULT false NOT NULL,
	"read_only_plan" "plan",
	"read_only_until" timestamp with time zone,
	"stripe_customer_id" text,
	"stripe_subscription_id" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscriptions_stripe_customer_id_unique" UNIQUE("stripe_customer_id"),
	CONSTRAINT "subscriptions_stripe_subscription_id_unique" UNIQUE("stripe_subscription_id")
);
--> statement-breakpoint
CREATE TABLE "tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"title" text NOT NULL,
	"due_date" date,
	"assignee_id" text,
	"related_type" text,
	"related_id" uuid,
	"done_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workspace_invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"email" text NOT NULL,
	"role" "member_role" NOT NULL,
	"token_hash" text NOT NULL,
	"invited_by" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_invites_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "workspace_members" (
	"workspace_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"role" "member_role" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_members_workspace_id_user_id_pk" PRIMARY KEY("workspace_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "workspaces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"kind" "workspace_kind" NOT NULL,
	"directory_investor_id" text,
	"sandbox_of" uuid,
	"brand_color" text,
	"logo_file_id" uuid,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspaces_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "investor_stats" (
	"investor_id" text PRIMARY KEY NOT NULL,
	"intros" integer DEFAULT 0 NOT NULL,
	"replies" integer DEFAULT 0 NOT NULL,
	"meetings" integer DEFAULT 0 NOT NULL,
	"passes" integer DEFAULT 0 NOT NULL,
	"investments" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "investors" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"country" text,
	"region" text,
	"location" text,
	"website" text,
	"favicon_url" text,
	"linkedin_url" text,
	"description" text,
	"stage_codes" text,
	"sectors" text[] DEFAULT '{}' NOT NULL,
	"sector_focus_text" text,
	"generalist" boolean DEFAULT false NOT NULL,
	"investment_geography" text,
	"cheque_text" text,
	"cheque_min_usd" numeric(20, 4),
	"cheque_max_usd" numeric(20, 4),
	"fund_size_text" text,
	"fund_size_usd_m" real,
	"fund_year" integer,
	"investment_count" integer,
	"can_lead" boolean,
	"source_list_count" integer DEFAULT 1 NOT NULL,
	"inactive" boolean DEFAULT false NOT NULL,
	"opted_out" boolean DEFAULT false NOT NULL,
	"capacity_per_round" integer,
	"extra" jsonb,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "match_profiles" (
	"user_id" text PRIMARY KEY NOT NULL,
	"stage" "company_stage" NOT NULL,
	"sectors" text[] DEFAULT '{}' NOT NULL,
	"geography" text,
	"round_size_usd" numeric(20, 4),
	"keywords" text,
	"investor_types" text,
	"workspace_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outcomes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"investor_id" text NOT NULL,
	"kind" "outcome_kind" NOT NULL,
	"source" "outcome_source" NOT NULL,
	"stage" "company_stage",
	"sector" text,
	"country" text,
	"match_score" integer,
	"dedupe_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "outcomes_dedupe_hash_unique" UNIQUE("dedupe_hash")
);
--> statement-breakpoint
CREATE TABLE "shortlist_items" (
	"user_id" text NOT NULL,
	"investor_id" text NOT NULL,
	"status" text DEFAULT 'to_contact' NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shortlist_items_user_id_investor_id_pk" PRIMARY KEY("user_id","investor_id")
);
--> statement-breakpoint
CREATE TABLE "companies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"domain" text,
	"website" text,
	"one_liner" text,
	"stage" "company_stage" DEFAULT 'seed' NOT NULL,
	"sectors" text[] DEFAULT '{}' NOT NULL,
	"country" text,
	"team_size" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "companies_workspace_id_unique" UNIQUE("workspace_id")
);
--> statement-breakpoint
CREATE TABLE "data_room_access_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"grant_id" uuid NOT NULL,
	"data_room_file_id" uuid NOT NULL,
	"action" text NOT NULL,
	"viewer_email" text NOT NULL,
	"ip" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "data_room_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"folder_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"label" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "data_room_folders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" "data_room_folder_kind" NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "data_room_grants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"raise_investor_id" uuid,
	"recipient_email" text NOT NULL,
	"slug" text NOT NULL,
	"folder_ids" uuid[] NOT NULL,
	"allow_download" boolean DEFAULT false NOT NULL,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "data_room_grants_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "deck_link_views" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"link_id" uuid NOT NULL,
	"visitor_id" text NOT NULL,
	"viewer_email" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"page_ms" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"total_ms" integer DEFAULT 0 NOT NULL,
	"downloaded" boolean DEFAULT false NOT NULL,
	"ip" text,
	"user_agent" text
);
--> statement-breakpoint
CREATE TABLE "deck_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"deck_id" uuid NOT NULL,
	"raise_investor_id" uuid,
	"recipient_label" text NOT NULL,
	"slug" text NOT NULL,
	"password_hash" text,
	"allow_download" boolean DEFAULT false NOT NULL,
	"require_email" boolean DEFAULT true NOT NULL,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deck_links_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "decks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"label" text NOT NULL,
	"version" integer NOT NULL,
	"file_id" uuid NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "listing_hides" (
	"investor_workspace_id" uuid NOT NULL,
	"listing_workspace_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "listings" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"one_liner" text NOT NULL,
	"stage" "company_stage" NOT NULL,
	"country" text,
	"round_size" numeric(20, 4),
	"currency" text DEFAULT 'EUR' NOT NULL,
	"sectors" text[] DEFAULT '{}' NOT NULL,
	"traction" text,
	"team_size" integer,
	"contact_email" text NOT NULL,
	"website" text,
	"deck_id" uuid,
	"published" boolean DEFAULT false NOT NULL,
	"published_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outreach" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"raise_investor_id" uuid NOT NULL,
	"kind" "outreach_kind" NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"summary" text NOT NULL,
	"direction" text,
	"source" "outreach_source" DEFAULT 'manual' NOT NULL,
	"external_id" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "raise_investors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"round_id" uuid NOT NULL,
	"investor_id" text,
	"name" text NOT NULL,
	"investor_type" text,
	"location" text,
	"website" text,
	"stage" "raise_stage" DEFAULT 'target' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"match_score" integer,
	"match_reasons" jsonb,
	"contact_name" text,
	"contact_email" text,
	"warm_intro_path" text,
	"amount_targeted" numeric(20, 4),
	"amount_committed" numeric(20, 4),
	"next_step" text,
	"due_date" date,
	"pass_reason" text,
	"notes" text,
	"stage_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"first_contact_at" timestamp with time zone,
	"first_reply_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "raise_stage_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"raise_investor_id" uuid NOT NULL,
	"from_stage" "raise_stage",
	"to_stage" "raise_stage" NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rounds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"stage" "company_stage" NOT NULL,
	"currency" text DEFAULT 'EUR' NOT NULL,
	"target_amount" numeric(20, 4),
	"target_close" date,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"round_id" uuid,
	"raise_investor_id" uuid,
	"target" text NOT NULL,
	"channel" "submission_channel" NOT NULL,
	"submitted_on" date NOT NULL,
	"deck_id" uuid,
	"status" "submission_status" DEFAULT 'submitted' NOT NULL,
	"responded_on" date,
	"decision" text,
	"reason" text,
	"application_id" uuid,
	"reminder_sent_at" timestamp with time zone,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "evaluation_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"ordered_by" text,
	"source" "order_source" DEFAULT 'founder' NOT NULL,
	"application_id" uuid,
	"deal_id" uuid,
	"tier" "eval_tier" NOT NULL,
	"state" "order_state" DEFAULT 'ordered' NOT NULL,
	"company_name" text NOT NULL,
	"stage" "company_stage" NOT NULL,
	"inputs" jsonb,
	"price_cents" integer DEFAULT 0 NOT NULL,
	"currency" text DEFAULT 'EUR' NOT NULL,
	"included_in_plan" boolean DEFAULT false NOT NULL,
	"stripe_checkout_session_id" text,
	"stripe_payment_intent_id" text,
	"paid_at" timestamp with time zone,
	"material_complete_at" timestamp with time zone,
	"promised_at" timestamp with time zone,
	"clock_paused_at" timestamp with time zone,
	"paused_ms" bigint DEFAULT 0 NOT NULL,
	"rereview_of_order_id" uuid,
	"refund_cents" integer DEFAULT 0 NOT NULL,
	"refund_reason" text,
	"failure_reason" text,
	"released_at" timestamp with time zone,
	"withdrawn_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "evaluation_orders_stripe_checkout_session_id_unique" UNIQUE("stripe_checkout_session_id")
);
--> statement-breakpoint
CREATE TABLE "evaluations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"scorecard" jsonb NOT NULL,
	"claims" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"red_flags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"questions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"valuation" jsonb,
	"memo" text NOT NULL,
	"model" text NOT NULL,
	"usage" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "order_files" (
	"order_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_files_order_id_file_id_pk" PRIMARY KEY("order_id","file_id")
);
--> statement-breakpoint
CREATE TABLE "order_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"author" "message_author" NOT NULL,
	"author_id" text,
	"body" text NOT NULL,
	"file_ids" uuid[] DEFAULT '{}' NOT NULL,
	"is_question" boolean DEFAULT false NOT NULL,
	"answered_at" timestamp with time zone,
	"gate" "gate_id",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quality_samples" (
	"order_id" uuid PRIMARY KEY NOT NULL,
	"second_partner_id" text,
	"grade_difference" integer,
	"notes" text,
	"discussed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "review_gates" (
	"order_id" uuid NOT NULL,
	"gate" "gate_id" NOT NULL,
	"assignee_id" text,
	"status" "gate_status" DEFAULT 'pending' NOT NULL,
	"due_at" timestamp with time zone,
	"signed_by" text,
	"signed_at" timestamp with time zone,
	"notes" text,
	"checklist" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"evidence_file_ids" uuid[] DEFAULT '{}' NOT NULL,
	"recommendation" text,
	"verdict" text,
	"sent_back_reason" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "review_gates_order_id_gate_pk" PRIMARY KEY("order_id","gate")
);
--> statement-breakpoint
CREATE TABLE "score_overrides" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"dimension" text NOT NULL,
	"sub_score" text NOT NULL,
	"from_score" integer NOT NULL,
	"to_score" integer NOT NULL,
	"reason" text NOT NULL,
	"by_user_id" text NOT NULL,
	"gate" "gate_id" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shared_report_views" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shared_report_id" uuid NOT NULL,
	"visitor_id" text NOT NULL,
	"viewed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip" text
);
--> statement-breakpoint
CREATE TABLE "shared_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"raise_investor_id" uuid,
	"recipient_label" text NOT NULL,
	"slug" text NOT NULL,
	"content_hash" text NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shared_reports_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"channel" "application_channel" NOT NULL,
	"status" "application_status" DEFAULT 'new' NOT NULL,
	"company_name" text NOT NULL,
	"website" text NOT NULL,
	"domain" text NOT NULL,
	"founder_name" text NOT NULL,
	"founder_email" text NOT NULL,
	"stage" "company_stage" NOT NULL,
	"sectors" text[] DEFAULT '{}' NOT NULL,
	"country" text NOT NULL,
	"round_size" numeric(20, 4) NOT NULL,
	"currency" text DEFAULT 'EUR' NOT NULL,
	"one_liner" text NOT NULL,
	"answers" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"deck_file_id" uuid,
	"consented_fields" text[] NOT NULL,
	"consented_at" timestamp with time zone NOT NULL,
	"validation" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"out_of_thesis" boolean DEFAULT false NOT NULL,
	"duplicate_of_id" uuid,
	"fit_score" integer,
	"fit_breakdown" jsonb,
	"scoring_status" "scoring_status" DEFAULT 'pending' NOT NULL,
	"scoring_error" text,
	"scored_at" timestamp with time zone,
	"evaluation_order_id" uuid,
	"review_requested" boolean DEFAULT false NOT NULL,
	"pass_reason" text,
	"deal_id" uuid,
	"founder_workspace_id" uuid,
	"external_ref" text,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cash_flows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"vehicle_id" uuid NOT NULL,
	"lp_id" uuid,
	"position_id" uuid,
	"kind" "cash_flow_kind" NOT NULL,
	"status" "cash_flow_status" DEFAULT 'settled' NOT NULL,
	"amount" numeric(20, 4) NOT NULL,
	"flow_date" date NOT NULL,
	"due_date" date,
	"notice_sent_at" timestamp with time zone,
	"note" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "coinvest_invitees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"offer_id" uuid NOT NULL,
	"lp_id" uuid,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"slug" text NOT NULL,
	"viewed_at" timestamp with time zone,
	"soft_amount" numeric(20, 4),
	"soft_note" text,
	"responded_at" timestamp with time zone,
	"declined" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "coinvest_invitees_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "coinvest_offers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"deal_id" uuid NOT NULL,
	"title" text NOT NULL,
	"summary" text NOT NULL,
	"allocation" numeric(20, 4),
	"minimum_ticket" numeric(20, 4),
	"currency" text DEFAULT 'EUR' NOT NULL,
	"deadline" date,
	"closed_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "company_updates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"period" text NOT NULL,
	"currency" text DEFAULT 'EUR' NOT NULL,
	"mrr" numeric(20, 4),
	"burn" numeric(20, 4),
	"cash" numeric(20, 4),
	"runway_months" numeric(20, 4),
	"headcount" integer,
	"highlights" text,
	"asks" text,
	"submitted_by_email" text,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "deal_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"deal_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"label" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "deals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"company_name" text NOT NULL,
	"website" text,
	"domain" text,
	"stage" "deal_stage" DEFAULT 'inbound' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"company_stage" "company_stage",
	"sectors" text[] DEFAULT '{}' NOT NULL,
	"country" text,
	"round_size" numeric(20, 4),
	"currency" text DEFAULT 'EUR' NOT NULL,
	"source" "deal_source" DEFAULT 'manual' NOT NULL,
	"owner_id" text,
	"next_step" text,
	"due_date" date,
	"pass_reason" text,
	"passed_at" timestamp with time zone,
	"fit_score" integer,
	"application_id" uuid,
	"source_listing_workspace_id" uuid,
	"evaluation_order_id" uuid,
	"notes" text,
	"stage_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "diligence_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"deal_id" uuid NOT NULL,
	"label" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"signed_by" text,
	"signed_at" timestamp with time zone,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ic_memos" (
	"deal_id" uuid PRIMARY KEY NOT NULL,
	"body" text NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lp_commitments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lp_id" uuid NOT NULL,
	"vehicle_id" uuid NOT NULL,
	"amount" numeric(20, 4) NOT NULL,
	"committed_on" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lp_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"vehicle_id" uuid NOT NULL,
	"kind" "report_kind" NOT NULL,
	"period" text NOT NULL,
	"lp_id" uuid,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"figures" jsonb NOT NULL,
	"file_id" uuid,
	"published_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"kind" "lp_kind" DEFAULT 'individual' NOT NULL,
	"user_id" text,
	"invite_token_hash" text,
	"invited_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lps_invite_token_hash_unique" UNIQUE("invite_token_hash")
);
--> statement-breakpoint
CREATE TABLE "marks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"position_id" uuid NOT NULL,
	"marked_on" date NOT NULL,
	"value" numeric(20, 4) NOT NULL,
	"method" "mark_method" NOT NULL,
	"fx_rate" numeric(20, 4) DEFAULT 1 NOT NULL,
	"fx_date" date,
	"note" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pitch_forms" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"intro" text,
	"accent_color" text,
	"logo_file_id" uuid,
	"questions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"share_scorecard_with_founder" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pitch_forms_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "portfolio_companies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"deal_id" uuid,
	"name" text NOT NULL,
	"website" text,
	"sector" text,
	"stage" "company_stage",
	"country" text,
	"founder_email" text,
	"update_slug" text NOT NULL,
	"updates_enabled" boolean DEFAULT true NOT NULL,
	"last_reminder_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "portfolio_companies_update_slug_unique" UNIQUE("update_slug")
);
--> statement-breakpoint
CREATE TABLE "positions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"vehicle_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"instrument" "instrument" NOT NULL,
	"status" "position_status" DEFAULT 'active' NOT NULL,
	"currency" text NOT NULL,
	"invested_on" date NOT NULL,
	"cost" numeric(20, 4) NOT NULL,
	"fx_rate" numeric(20, 4) DEFAULT 1 NOT NULL,
	"fx_date" date,
	"ownership_pct" numeric(9, 4),
	"shares" numeric(20, 4),
	"valuation_cap" numeric(20, 4),
	"discount_pct" numeric(9, 4),
	"interest_pct" numeric(9, 4),
	"maturity_on" date,
	"converted_from_id" uuid,
	"converted_on" date,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "report_sends" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"report_id" uuid NOT NULL,
	"lp_id" uuid NOT NULL,
	"email" text NOT NULL,
	"status" text NOT NULL,
	"error" text,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "report_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"kind" "report_kind" NOT NULL,
	"body" text NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "theses" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"stages" "company_stage"[] DEFAULT '{}' NOT NULL,
	"sectors" text[] DEFAULT '{}' NOT NULL,
	"countries" text[] DEFAULT '{}' NOT NULL,
	"currency" text DEFAULT 'EUR' NOT NULL,
	"round_min" numeric(20, 4),
	"round_max" numeric(20, 4),
	"cheque_min" numeric(20, 4),
	"cheque_max" numeric(20, 4),
	"can_lead" boolean DEFAULT false NOT NULL,
	"capacity_per_round" integer,
	"weekly_digest" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vehicles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" "vehicle_kind" NOT NULL,
	"currency" text DEFAULT 'EUR' NOT NULL,
	"vintage" integer,
	"target_size" numeric(20, 4),
	"management_fee_pct" numeric(9, 4),
	"carry_pct" numeric(9, 4),
	"hurdle_pct" numeric(9, 4),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "api_keys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"env" "api_key_env" NOT NULL,
	"prefix" text NOT NULL,
	"key_hash" text NOT NULL,
	"can_write" boolean DEFAULT false NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "api_keys_key_hash_unique" UNIQUE("key_hash")
);
--> statement-breakpoint
CREATE TABLE "webhook_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"endpoint_id" uuid NOT NULL,
	"event" text NOT NULL,
	"payload" jsonb NOT NULL,
	"status" "delivery_status" DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"response_status" integer,
	"response_snippet" text,
	"give_up_at" timestamp with time zone NOT NULL,
	"delivered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "webhook_endpoints" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"url" text NOT NULL,
	"secret_encrypted" text NOT NULL,
	"events" text[] NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "two_factor" ADD CONSTRAINT "two_factor_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "demo_requests" ADD CONSTRAINT "demo_requests_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "demo_requests" ADD CONSTRAINT "demo_requests_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_uploaded_by_user_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_members" ADD CONSTRAINT "staff_members_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_assignee_id_user_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_invites" ADD CONSTRAINT "workspace_invites_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_invites" ADD CONSTRAINT "workspace_invites_invited_by_user_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_members" ADD CONSTRAINT "workspace_members_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_members" ADD CONSTRAINT "workspace_members_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investor_stats" ADD CONSTRAINT "investor_stats_investor_id_investors_id_fk" FOREIGN KEY ("investor_id") REFERENCES "public"."investors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_profiles" ADD CONSTRAINT "match_profiles_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outcomes" ADD CONSTRAINT "outcomes_investor_id_investors_id_fk" FOREIGN KEY ("investor_id") REFERENCES "public"."investors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shortlist_items" ADD CONSTRAINT "shortlist_items_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shortlist_items" ADD CONSTRAINT "shortlist_items_investor_id_investors_id_fk" FOREIGN KEY ("investor_id") REFERENCES "public"."investors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "companies" ADD CONSTRAINT "companies_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_room_access_log" ADD CONSTRAINT "data_room_access_log_grant_id_data_room_grants_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."data_room_grants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_room_access_log" ADD CONSTRAINT "data_room_access_log_data_room_file_id_data_room_files_id_fk" FOREIGN KEY ("data_room_file_id") REFERENCES "public"."data_room_files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_room_files" ADD CONSTRAINT "data_room_files_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_room_files" ADD CONSTRAINT "data_room_files_folder_id_data_room_folders_id_fk" FOREIGN KEY ("folder_id") REFERENCES "public"."data_room_folders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_room_files" ADD CONSTRAINT "data_room_files_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_room_folders" ADD CONSTRAINT "data_room_folders_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_room_grants" ADD CONSTRAINT "data_room_grants_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_room_grants" ADD CONSTRAINT "data_room_grants_raise_investor_id_raise_investors_id_fk" FOREIGN KEY ("raise_investor_id") REFERENCES "public"."raise_investors"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_room_grants" ADD CONSTRAINT "data_room_grants_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deck_link_views" ADD CONSTRAINT "deck_link_views_link_id_deck_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."deck_links"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deck_links" ADD CONSTRAINT "deck_links_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deck_links" ADD CONSTRAINT "deck_links_deck_id_decks_id_fk" FOREIGN KEY ("deck_id") REFERENCES "public"."decks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deck_links" ADD CONSTRAINT "deck_links_raise_investor_id_raise_investors_id_fk" FOREIGN KEY ("raise_investor_id") REFERENCES "public"."raise_investors"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deck_links" ADD CONSTRAINT "deck_links_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decks" ADD CONSTRAINT "decks_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decks" ADD CONSTRAINT "decks_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decks" ADD CONSTRAINT "decks_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_hides" ADD CONSTRAINT "listing_hides_investor_workspace_id_workspaces_id_fk" FOREIGN KEY ("investor_workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_hides" ADD CONSTRAINT "listing_hides_listing_workspace_id_listings_workspace_id_fk" FOREIGN KEY ("listing_workspace_id") REFERENCES "public"."listings"("workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listings" ADD CONSTRAINT "listings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listings" ADD CONSTRAINT "listings_deck_id_decks_id_fk" FOREIGN KEY ("deck_id") REFERENCES "public"."decks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach" ADD CONSTRAINT "outreach_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach" ADD CONSTRAINT "outreach_raise_investor_id_raise_investors_id_fk" FOREIGN KEY ("raise_investor_id") REFERENCES "public"."raise_investors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach" ADD CONSTRAINT "outreach_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "raise_investors" ADD CONSTRAINT "raise_investors_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "raise_investors" ADD CONSTRAINT "raise_investors_round_id_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."rounds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "raise_investors" ADD CONSTRAINT "raise_investors_investor_id_investors_id_fk" FOREIGN KEY ("investor_id") REFERENCES "public"."investors"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "raise_stage_events" ADD CONSTRAINT "raise_stage_events_raise_investor_id_raise_investors_id_fk" FOREIGN KEY ("raise_investor_id") REFERENCES "public"."raise_investors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rounds" ADD CONSTRAINT "rounds_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_round_id_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."rounds"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_raise_investor_id_raise_investors_id_fk" FOREIGN KEY ("raise_investor_id") REFERENCES "public"."raise_investors"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_deck_id_decks_id_fk" FOREIGN KEY ("deck_id") REFERENCES "public"."decks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluation_orders" ADD CONSTRAINT "evaluation_orders_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluation_orders" ADD CONSTRAINT "evaluation_orders_ordered_by_user_id_fk" FOREIGN KEY ("ordered_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluations" ADD CONSTRAINT "evaluations_order_id_evaluation_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."evaluation_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_files" ADD CONSTRAINT "order_files_order_id_evaluation_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."evaluation_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_files" ADD CONSTRAINT "order_files_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_messages" ADD CONSTRAINT "order_messages_order_id_evaluation_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."evaluation_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_messages" ADD CONSTRAINT "order_messages_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quality_samples" ADD CONSTRAINT "quality_samples_order_id_evaluation_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."evaluation_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quality_samples" ADD CONSTRAINT "quality_samples_second_partner_id_user_id_fk" FOREIGN KEY ("second_partner_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_gates" ADD CONSTRAINT "review_gates_order_id_evaluation_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."evaluation_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_gates" ADD CONSTRAINT "review_gates_assignee_id_user_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_gates" ADD CONSTRAINT "review_gates_signed_by_user_id_fk" FOREIGN KEY ("signed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "score_overrides" ADD CONSTRAINT "score_overrides_order_id_evaluation_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."evaluation_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "score_overrides" ADD CONSTRAINT "score_overrides_by_user_id_user_id_fk" FOREIGN KEY ("by_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_report_views" ADD CONSTRAINT "shared_report_views_shared_report_id_shared_reports_id_fk" FOREIGN KEY ("shared_report_id") REFERENCES "public"."shared_reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_reports" ADD CONSTRAINT "shared_reports_order_id_evaluation_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."evaluation_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_reports" ADD CONSTRAINT "shared_reports_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_reports" ADD CONSTRAINT "shared_reports_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_deck_file_id_files_id_fk" FOREIGN KEY ("deck_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_flows" ADD CONSTRAINT "cash_flows_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_flows" ADD CONSTRAINT "cash_flows_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_flows" ADD CONSTRAINT "cash_flows_lp_id_lps_id_fk" FOREIGN KEY ("lp_id") REFERENCES "public"."lps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_flows" ADD CONSTRAINT "cash_flows_position_id_positions_id_fk" FOREIGN KEY ("position_id") REFERENCES "public"."positions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_flows" ADD CONSTRAINT "cash_flows_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coinvest_invitees" ADD CONSTRAINT "coinvest_invitees_offer_id_coinvest_offers_id_fk" FOREIGN KEY ("offer_id") REFERENCES "public"."coinvest_offers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coinvest_invitees" ADD CONSTRAINT "coinvest_invitees_lp_id_lps_id_fk" FOREIGN KEY ("lp_id") REFERENCES "public"."lps"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coinvest_offers" ADD CONSTRAINT "coinvest_offers_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coinvest_offers" ADD CONSTRAINT "coinvest_offers_deal_id_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coinvest_offers" ADD CONSTRAINT "coinvest_offers_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_updates" ADD CONSTRAINT "company_updates_company_id_portfolio_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."portfolio_companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deal_documents" ADD CONSTRAINT "deal_documents_deal_id_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deal_documents" ADD CONSTRAINT "deal_documents_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deal_documents" ADD CONSTRAINT "deal_documents_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deals" ADD CONSTRAINT "deals_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deals" ADD CONSTRAINT "deals_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deals" ADD CONSTRAINT "deals_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diligence_items" ADD CONSTRAINT "diligence_items_deal_id_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diligence_items" ADD CONSTRAINT "diligence_items_signed_by_user_id_fk" FOREIGN KEY ("signed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ic_memos" ADD CONSTRAINT "ic_memos_deal_id_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ic_memos" ADD CONSTRAINT "ic_memos_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lp_commitments" ADD CONSTRAINT "lp_commitments_lp_id_lps_id_fk" FOREIGN KEY ("lp_id") REFERENCES "public"."lps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lp_commitments" ADD CONSTRAINT "lp_commitments_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lp_reports" ADD CONSTRAINT "lp_reports_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lp_reports" ADD CONSTRAINT "lp_reports_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lp_reports" ADD CONSTRAINT "lp_reports_lp_id_lps_id_fk" FOREIGN KEY ("lp_id") REFERENCES "public"."lps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lp_reports" ADD CONSTRAINT "lp_reports_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lp_reports" ADD CONSTRAINT "lp_reports_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lps" ADD CONSTRAINT "lps_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lps" ADD CONSTRAINT "lps_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marks" ADD CONSTRAINT "marks_position_id_positions_id_fk" FOREIGN KEY ("position_id") REFERENCES "public"."positions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marks" ADD CONSTRAINT "marks_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pitch_forms" ADD CONSTRAINT "pitch_forms_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portfolio_companies" ADD CONSTRAINT "portfolio_companies_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portfolio_companies" ADD CONSTRAINT "portfolio_companies_deal_id_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "positions" ADD CONSTRAINT "positions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "positions" ADD CONSTRAINT "positions_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "positions" ADD CONSTRAINT "positions_company_id_portfolio_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."portfolio_companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_sends" ADD CONSTRAINT "report_sends_report_id_lp_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."lp_reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_sends" ADD CONSTRAINT "report_sends_lp_id_lps_id_fk" FOREIGN KEY ("lp_id") REFERENCES "public"."lps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_templates" ADD CONSTRAINT "report_templates_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_templates" ADD CONSTRAINT "report_templates_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "theses" ADD CONSTRAINT "theses_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_endpoint_id_webhook_endpoints_id_fk" FOREIGN KEY ("endpoint_id") REFERENCES "public"."webhook_endpoints"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_endpoints" ADD CONSTRAINT "webhook_endpoints_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_endpoints" ADD CONSTRAINT "webhook_endpoints_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_user_idx" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "session_user_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "two_factor_user_idx" ON "two_factor" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" USING btree ("identifier");--> statement-breakpoint
CREATE INDEX "audit_workspace_time_idx" ON "audit_events" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_target_idx" ON "audit_events" USING btree ("target_type","target_id");--> statement-breakpoint
CREATE INDEX "files_workspace_idx" ON "files" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "jobs_due_idx" ON "jobs" USING btree ("status","run_at");--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_dedupe_idx" ON "jobs" USING btree ("dedupe_key") WHERE "jobs"."dedupe_key" is not null and "jobs"."status" in ('queued','running');--> statement-breakpoint
CREATE INDEX "tasks_workspace_due_idx" ON "tasks" USING btree ("workspace_id","due_date");--> statement-breakpoint
CREATE INDEX "invites_workspace_idx" ON "workspace_invites" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "members_user_idx" ON "workspace_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "investors_country_idx" ON "investors" USING btree ("country");--> statement-breakpoint
CREATE INDEX "investors_type_idx" ON "investors" USING btree ("type");--> statement-breakpoint
CREATE INDEX "outcomes_investor_idx" ON "outcomes" USING btree ("investor_id");--> statement-breakpoint
CREATE INDEX "dr_access_grant_idx" ON "data_room_access_log" USING btree ("grant_id","at");--> statement-breakpoint
CREATE INDEX "dr_files_folder_idx" ON "data_room_files" USING btree ("folder_id");--> statement-breakpoint
CREATE INDEX "dr_folders_workspace_idx" ON "data_room_folders" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "dr_grants_workspace_idx" ON "data_room_grants" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "deck_link_views_link_idx" ON "deck_link_views" USING btree ("link_id","started_at");--> statement-breakpoint
CREATE INDEX "deck_links_workspace_idx" ON "deck_links" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "decks_version_idx" ON "decks" USING btree ("workspace_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "listing_hides_pk" ON "listing_hides" USING btree ("investor_workspace_id","listing_workspace_id");--> statement-breakpoint
CREATE INDEX "outreach_investor_idx" ON "outreach" USING btree ("raise_investor_id","occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX "outreach_external_idx" ON "outreach" USING btree ("workspace_id","source","external_id");--> statement-breakpoint
CREATE INDEX "raise_investors_round_idx" ON "raise_investors" USING btree ("round_id","stage");--> statement-breakpoint
CREATE UNIQUE INDEX "raise_investors_round_investor_idx" ON "raise_investors" USING btree ("round_id","investor_id");--> statement-breakpoint
CREATE INDEX "raise_stage_events_inv_idx" ON "raise_stage_events" USING btree ("raise_investor_id");--> statement-breakpoint
CREATE INDEX "rounds_workspace_idx" ON "rounds" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "submissions_workspace_idx" ON "submissions" USING btree ("workspace_id","submitted_on");--> statement-breakpoint
CREATE INDEX "orders_workspace_idx" ON "evaluation_orders" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "orders_state_idx" ON "evaluation_orders" USING btree ("state","promised_at");--> statement-breakpoint
CREATE INDEX "evaluations_order_idx" ON "evaluations" USING btree ("order_id","version");--> statement-breakpoint
CREATE INDEX "order_messages_order_idx" ON "order_messages" USING btree ("order_id","created_at");--> statement-breakpoint
CREATE INDEX "overrides_order_idx" ON "score_overrides" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "shared_report_views_idx" ON "shared_report_views" USING btree ("shared_report_id","viewed_at");--> statement-breakpoint
CREATE INDEX "shared_reports_order_idx" ON "shared_reports" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "applications_workspace_idx" ON "applications" USING btree ("workspace_id","submitted_at");--> statement-breakpoint
CREATE INDEX "applications_domain_idx" ON "applications" USING btree ("workspace_id","domain");--> statement-breakpoint
CREATE INDEX "cash_flows_vehicle_idx" ON "cash_flows" USING btree ("vehicle_id","flow_date");--> statement-breakpoint
CREATE UNIQUE INDEX "coinvest_invitees_offer_email_idx" ON "coinvest_invitees" USING btree ("offer_id","email");--> statement-breakpoint
CREATE INDEX "coinvest_offers_workspace_idx" ON "coinvest_offers" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "company_updates_period_idx" ON "company_updates" USING btree ("company_id","period");--> statement-breakpoint
CREATE INDEX "deal_documents_deal_idx" ON "deal_documents" USING btree ("deal_id");--> statement-breakpoint
CREATE INDEX "deals_workspace_stage_idx" ON "deals" USING btree ("workspace_id","stage");--> statement-breakpoint
CREATE INDEX "diligence_items_deal_idx" ON "diligence_items" USING btree ("deal_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "lp_commitments_lp_vehicle_idx" ON "lp_commitments" USING btree ("lp_id","vehicle_id");--> statement-breakpoint
CREATE INDEX "lp_reports_vehicle_idx" ON "lp_reports" USING btree ("vehicle_id","period");--> statement-breakpoint
CREATE INDEX "lps_workspace_idx" ON "lps" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "lps_workspace_email_idx" ON "lps" USING btree ("workspace_id","email");--> statement-breakpoint
CREATE INDEX "marks_position_idx" ON "marks" USING btree ("position_id","marked_on");--> statement-breakpoint
CREATE INDEX "portfolio_companies_workspace_idx" ON "portfolio_companies" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "positions_vehicle_idx" ON "positions" USING btree ("vehicle_id");--> statement-breakpoint
CREATE INDEX "positions_company_idx" ON "positions" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "report_sends_report_idx" ON "report_sends" USING btree ("report_id");--> statement-breakpoint
CREATE UNIQUE INDEX "report_templates_kind_idx" ON "report_templates" USING btree ("workspace_id","kind");--> statement-breakpoint
CREATE INDEX "vehicles_workspace_idx" ON "vehicles" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "api_keys_workspace_idx" ON "api_keys" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "webhook_deliveries_due_idx" ON "webhook_deliveries" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "webhook_deliveries_endpoint_idx" ON "webhook_deliveries" USING btree ("endpoint_id","created_at");--> statement-breakpoint
CREATE INDEX "webhook_endpoints_workspace_idx" ON "webhook_endpoints" USING btree ("workspace_id");