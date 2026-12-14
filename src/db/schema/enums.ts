import { pgEnum } from "drizzle-orm/pg-core";

export const workspaceKind = pgEnum("workspace_kind", ["founder", "investor"]);
export const memberRole = pgEnum("member_role", ["owner", "member", "viewer"]);

export const plan = pgEnum("plan", ["free", "founder_pro", "investor_pro", "investor_fund"]);
export const subscriptionStatus = pgEnum("subscription_status", [
  "none",
  "trialing",
  "active",
  "past_due",
  "canceled",
]);
export const billingInterval = pgEnum("billing_interval", ["month", "year"]);

export const companyStage = pgEnum("company_stage", [
  "pre_seed",
  "seed",
  "series_a",
  "series_b",
  "series_c_plus",
  "growth",
]);

/** Raise CRM board columns, in spec order. */
export const raiseStage = pgEnum("raise_stage", [
  "target",
  "intro_requested",
  "deck_sent",
  "meeting",
  "diligence",
  "term_sheet",
  "committed",
  "passed",
]);

/** Portfolio deal pipeline columns, in spec order. */
export const dealStage = pgEnum("deal_stage", [
  "inbound",
  "screening",
  "diligence",
  "ic",
  "term_sheet",
  "closed",
  "passed",
]);

export const dealSource = pgEnum("deal_source", [
  "roundpath_intro",
  "pitch_form",
  "api",
  "sourcing",
  "warm_intro",
  "event",
  "outbound",
  "manual",
]);

export const outreachKind = pgEnum("outreach_kind", [
  "email",
  "call",
  "meeting",
  "intro",
  "deck_sent",
  "follow_up",
  "note",
]);
export const outreachSource = pgEnum("outreach_source", ["manual", "gmail", "outlook"]);

export const submissionChannel = pgEnum("submission_channel", [
  "email",
  "warm_intro",
  "fund_portal",
  "accelerator",
  "roundpath_form",
  "event",
  "other",
]);
export const submissionStatus = pgEnum("submission_status", [
  "submitted",
  "opened",
  "replied",
  "meeting",
  "passed",
  "no_response",
]);

export const dataRoomFolderKind = pgEnum("data_room_folder_kind", [
  "financials",
  "legal",
  "cap_table",
  "product",
  "other",
]);

export const evalTier = pgEnum("eval_tier", ["snapshot", "pro", "premium"]);
export const orderState = pgEnum("order_state", [
  "ordered",
  "ai_draft",
  "in_review",
  "questions",
  "released",
  "shared",
  "withdrawn",
  "failed",
]);
export const orderSource = pgEnum("order_source", ["founder", "inbound_application", "deal"]);
export const gateId = pgEnum("gate_id", ["G1", "G2", "G3", "G4", "G5", "G6"]);
export const gateStatus = pgEnum("gate_status", ["pending", "signed", "sent_back"]);
export const staffRole = pgEnum("staff_role", [
  "analyst",
  "financial_modeller",
  "valuation_lead",
  "partner",
]);
export const messageAuthor = pgEnum("message_author", ["founder", "investor", "reviewer", "system"]);

export const instrument = pgEnum("instrument", ["equity", "safe", "convertible", "token", "other"]);
export const markMethod = pgEnum("mark_method", [
  "cost",
  "last_priced_round",
  "revenue_multiple",
  "written_down",
  "exited",
  "other",
]);
export const positionStatus = pgEnum("position_status", ["active", "converted", "exited", "written_off"]);
export const vehicleKind = pgEnum("vehicle_kind", ["fund", "spv", "syndicate", "personal"]);
export const cashFlowKind = pgEnum("cash_flow_kind", [
  "capital_call",
  "distribution",
  "investment",
  "proceeds",
  "management_fee",
  "expense",
]);
export const cashFlowStatus = pgEnum("cash_flow_status", ["scheduled", "called", "settled"]);
export const lpKind = pgEnum("lp_kind", ["individual", "institution", "family_office", "fund_of_funds"]);
export const reportKind = pgEnum("report_kind", ["quarterly_letter", "capital_account"]);

export const applicationChannel = pgEnum("application_channel", ["form", "api", "intro"]);
export const applicationStatus = pgEnum("application_status", [
  "new",
  "screening",
  "diligence",
  "more_info_requested",
  "passed",
  "invested",
]);
export const scoringStatus = pgEnum("scoring_status", ["pending", "scoring", "scored", "failed"]);

export const outcomeKind = pgEnum("outcome_kind", ["reply", "no_reply", "meeting", "pass", "investment"]);
export const outcomeSource = pgEnum("outcome_source", ["raise", "portfolio", "application"]);

export const fileStatus = pgEnum("file_status", ["pending", "ready", "rejected"]);
export const filePurpose = pgEnum("file_purpose", [
  "deck",
  "data_room",
  "order_input",
  "order_evidence",
  "review_working",
  "deal_document",
  "application_deck",
  "report_pdf",
  "lp_document",
  "logo",
  "export",
]);

export const actorType = pgEnum("actor_type", ["user", "staff", "api_key", "ai", "system", "public"]);
export const jobStatus = pgEnum("job_status", ["queued", "running", "done", "failed"]);
export const apiKeyEnv = pgEnum("api_key_env", ["live", "test"]);
export const deliveryStatus = pgEnum("delivery_status", ["pending", "succeeded", "failed"]);
export const integrationProvider = pgEnum("integration_provider", ["google", "microsoft", "hubspot"]);
export const integrationStatus = pgEnum("integration_status", ["active", "needs_reconnect", "disconnected"]);
