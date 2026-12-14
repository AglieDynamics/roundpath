import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { amount, createdAt, id, percent, updatedAt } from "./columns";
import { files, workspaces } from "./core";
import {
  applicationChannel,
  applicationStatus,
  cashFlowKind,
  cashFlowStatus,
  companyStage,
  dealSource,
  dealStage,
  instrument,
  lpKind,
  markMethod,
  positionStatus,
  reportKind,
  scoringStatus,
  vehicleKind,
} from "./enums";

/** The investor's thesis: drives Match visibility, Sourcing ranking and pitch-form validation. */
export const theses = pgTable("theses", {
  workspaceId: uuid("workspace_id")
    .primaryKey()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  stages: companyStage("stages").array().notNull().default([]),
  sectors: text("sectors").array().notNull().default([]),
  countries: text("countries").array().notNull().default([]),
  currency: text("currency").notNull().default("EUR"),
  roundMin: amount("round_min"),
  roundMax: amount("round_max"),
  chequeMin: amount("cheque_min"),
  chequeMax: amount("cheque_max"),
  canLead: boolean("can_lead").notNull().default(false),
  /** New introductions the team can answer per round (feeds capacity allocation). */
  capacityPerRound: integer("capacity_per_round"),
  weeklyDigest: boolean("weekly_digest").notNull().default(true),
  updatedAt: updatedAt(),
});

export const deals = pgTable(
  "deals",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    companyName: text("company_name").notNull(),
    website: text("website"),
    domain: text("domain"),
    stage: dealStage("stage").notNull().default("inbound"),
    position: integer("position").notNull().default(0),
    companyStage: companyStage("company_stage"),
    sectors: text("sectors").array().notNull().default([]),
    country: text("country"),
    roundSize: amount("round_size"),
    currency: text("currency").notNull().default("EUR"),
    source: dealSource("source").notNull().default("manual"),
    ownerId: text("owner_id").references(() => user.id, { onDelete: "set null" }),
    nextStep: text("next_step"),
    dueDate: date("due_date", { mode: "string" }),
    passReason: text("pass_reason"),
    passedAt: timestamp("passed_at", { withTimezone: true }),
    fitScore: integer("fit_score"),
    applicationId: uuid("application_id"),
    sourceListingWorkspaceId: uuid("source_listing_workspace_id"),
    evaluationOrderId: uuid("evaluation_order_id"),
    notes: text("notes"),
    stageChangedAt: timestamp("stage_changed_at", { withTimezone: true }).notNull().defaultNow(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("deals_workspace_stage_idx").on(t.workspaceId, t.stage),
    // A listed startup is added to an investor's pipeline at most once.
    uniqueIndex("deals_listing_idx")
      .on(t.workspaceId, t.sourceListingWorkspaceId)
      .where(sql`${t.sourceListingWorkspaceId} is not null`),
  ],
);

export const dealDocuments = pgTable(
  "deal_documents",
  {
    id: id(),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deals.id, { onDelete: "cascade" }),
    fileId: uuid("file_id")
      .notNull()
      .references(() => files.id),
    label: text("label").notNull(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("deal_documents_deal_idx").on(t.dealId)],
);

/** Diligence checklist: a named person signs each item. */
export const diligenceItems = pgTable(
  "diligence_items",
  {
    id: id(),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deals.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    position: integer("position").notNull().default(0),
    signedBy: text("signed_by").references(() => user.id, { onDelete: "set null" }),
    signedAt: timestamp("signed_at", { withTimezone: true }),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [index("diligence_items_deal_idx").on(t.dealId, t.position)],
);

export const icMemos = pgTable("ic_memos", {
  dealId: uuid("deal_id")
    .primaryKey()
    .references(() => deals.id, { onDelete: "cascade" }),
  body: text("body").notNull(),
  updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
  updatedAt: updatedAt(),
});

/** A fund, SPV, syndicate or personal book. Metrics are computed per vehicle. */
export const vehicles = pgTable(
  "vehicles",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: vehicleKind("kind").notNull(),
    currency: text("currency").notNull().default("EUR"),
    vintage: integer("vintage"),
    targetSize: amount("target_size"),
    managementFeePct: percent("management_fee_pct"),
    carryPct: percent("carry_pct"),
    hurdlePct: percent("hurdle_pct"),
    createdAt: createdAt(),
  },
  (t) => [index("vehicles_workspace_idx").on(t.workspaceId)],
);

/** A company the investor holds. Founders post monthly updates through updateSlug. */
export const portfolioCompanies = pgTable(
  "portfolio_companies",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    dealId: uuid("deal_id").references(() => deals.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    website: text("website"),
    sector: text("sector"),
    stage: companyStage("stage"),
    country: text("country"),
    founderEmail: text("founder_email"),
    updateSlug: text("update_slug").notNull().unique(),
    updatesEnabled: boolean("updates_enabled").notNull().default(true),
    lastReminderAt: timestamp("last_reminder_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("portfolio_companies_workspace_idx").on(t.workspaceId)],
);

/**
 * One holding. Amounts are in the position's currency; fxRate converts to the vehicle
 * currency as of fxDate. A SAFE or note that converts gets status "converted" and a new
 * equity position with convertedFromId pointing back.
 */
export const positions = pgTable(
  "positions",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    vehicleId: uuid("vehicle_id")
      .notNull()
      .references(() => vehicles.id, { onDelete: "cascade" }),
    companyId: uuid("company_id")
      .notNull()
      .references(() => portfolioCompanies.id, { onDelete: "cascade" }),
    instrument: instrument("instrument").notNull(),
    status: positionStatus("status").notNull().default("active"),
    currency: text("currency").notNull(),
    investedOn: date("invested_on", { mode: "string" }).notNull(),
    cost: amount("cost").notNull(),
    fxRate: amount("fx_rate").notNull().default(1),
    fxDate: date("fx_date", { mode: "string" }),
    ownershipPct: percent("ownership_pct"),
    shares: amount("shares"),
    /** SAFE / convertible terms. */
    valuationCap: amount("valuation_cap"),
    discountPct: percent("discount_pct"),
    interestPct: percent("interest_pct"),
    maturityOn: date("maturity_on", { mode: "string" }),
    convertedFromId: uuid("converted_from_id"),
    convertedOn: date("converted_on", { mode: "string" }),
    notes: text("notes"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("positions_vehicle_idx").on(t.vehicleId),
    index("positions_company_idx").on(t.companyId),
    // A SAFE or note converts once.
    uniqueIndex("positions_converted_from_idx")
      .on(t.convertedFromId)
      .where(sql`${t.convertedFromId} is not null`),
  ],
);

/** Mark history. Marks are appended, never overwritten. */
export const marks = pgTable(
  "marks",
  {
    id: id(),
    positionId: uuid("position_id")
      .notNull()
      .references(() => positions.id, { onDelete: "cascade" }),
    markedOn: date("marked_on", { mode: "string" }).notNull(),
    value: amount("value").notNull(),
    method: markMethod("method").notNull(),
    fxRate: amount("fx_rate").notNull().default(1),
    fxDate: date("fx_date", { mode: "string" }),
    note: text("note"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("marks_position_idx").on(t.positionId, t.markedOn)],
);

/** Monthly founder update, posted through a link without login. */
export const companyUpdates = pgTable(
  "company_updates",
  {
    id: id(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => portfolioCompanies.id, { onDelete: "cascade" }),
    /** YYYY-MM */
    period: text("period").notNull(),
    currency: text("currency").notNull().default("EUR"),
    mrr: amount("mrr"),
    burn: amount("burn"),
    cash: amount("cash"),
    runwayMonths: amount("runway_months"),
    headcount: integer("headcount"),
    highlights: text("highlights"),
    asks: text("asks"),
    submittedByEmail: text("submitted_by_email"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
    /** Last edit by the submitter (submittedAt stays the first send, which bounds the edit window). */
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("company_updates_period_idx").on(t.companyId, t.period)],
);

export const lps = pgTable(
  "lps",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    email: text("email").notNull(),
    kind: lpKind("kind").notNull().default("individual"),
    /** Set once the LP accepts their portal invite and signs in. */
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    inviteTokenHash: text("invite_token_hash").unique(),
    invitedAt: timestamp("invited_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("lps_workspace_idx").on(t.workspaceId),
    uniqueIndex("lps_workspace_email_idx").on(t.workspaceId, t.email),
  ],
);

export const lpCommitments = pgTable(
  "lp_commitments",
  {
    id: id(),
    lpId: uuid("lp_id")
      .notNull()
      .references(() => lps.id, { onDelete: "cascade" }),
    vehicleId: uuid("vehicle_id")
      .notNull()
      .references(() => vehicles.id, { onDelete: "cascade" }),
    amount: amount("amount").notNull(),
    committedOn: date("committed_on", { mode: "string" }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("lp_commitments_lp_vehicle_idx").on(t.lpId, t.vehicleId)],
);

/**
 * Cash flow ledger. Capital calls and distributions are per LP; investments and proceeds
 * are per position. Records only: RoundPath never holds or moves money.
 */
export const cashFlows = pgTable(
  "cash_flows",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    vehicleId: uuid("vehicle_id")
      .notNull()
      .references(() => vehicles.id, { onDelete: "cascade" }),
    lpId: uuid("lp_id").references(() => lps.id, { onDelete: "cascade" }),
    positionId: uuid("position_id").references(() => positions.id, { onDelete: "set null" }),
    kind: cashFlowKind("kind").notNull(),
    status: cashFlowStatus("status").notNull().default("settled"),
    /** Positive amount in the vehicle currency; direction comes from kind. */
    amount: amount("amount").notNull(),
    flowDate: date("flow_date", { mode: "string" }).notNull(),
    /** Capital calls only: the call (notice) date, kept when the call is received and flowDate becomes the date received. */
    calledOn: date("called_on", { mode: "string" }),
    dueDate: date("due_date", { mode: "string" }),
    noticeSentAt: timestamp("notice_sent_at", { withTimezone: true }),
    note: text("note"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("cash_flows_vehicle_idx").on(t.vehicleId, t.flowDate), index("cash_flows_position_idx").on(t.positionId)],
);

/** Editable LP letter template with {{placeholders}}. */
export const reportTemplates = pgTable(
  "report_templates",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    kind: reportKind("kind").notNull(),
    body: text("body").notNull(),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("report_templates_kind_idx").on(t.workspaceId, t.kind)],
);

/** Generated quarterly letters and capital account statements, archived as PDF. */
export const lpReports = pgTable(
  "lp_reports",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    vehicleId: uuid("vehicle_id")
      .notNull()
      .references(() => vehicles.id, { onDelete: "cascade" }),
    kind: reportKind("kind").notNull(),
    /** e.g. 2026-Q4 */
    period: text("period").notNull(),
    lpId: uuid("lp_id").references(() => lps.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    body: text("body").notNull(),
    figures: jsonb("figures").$type<Record<string, number | string | null>>().notNull(),
    fileId: uuid("file_id").references(() => files.id),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("lp_reports_vehicle_idx").on(t.vehicleId, t.period)],
);

export const reportSends = pgTable(
  "report_sends",
  {
    id: id(),
    reportId: uuid("report_id")
      .notNull()
      .references(() => lpReports.id, { onDelete: "cascade" }),
    lpId: uuid("lp_id")
      .notNull()
      .references(() => lps.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    status: text("status").notNull(),
    error: text("error"),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("report_sends_report_idx").on(t.reportId)],
);

/** A deal shared with selected LPs or co-investors for soft commitments. */
export const coinvestOffers = pgTable(
  "coinvest_offers",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deals.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    allocation: amount("allocation"),
    minimumTicket: amount("minimum_ticket"),
    currency: text("currency").notNull().default("EUR"),
    deadline: date("deadline", { mode: "string" }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("coinvest_offers_workspace_idx").on(t.workspaceId)],
);

export const coinvestInvitees = pgTable(
  "coinvest_invitees",
  {
    id: id(),
    offerId: uuid("offer_id")
      .notNull()
      .references(() => coinvestOffers.id, { onDelete: "cascade" }),
    lpId: uuid("lp_id").references(() => lps.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    email: text("email").notNull(),
    slug: text("slug").notNull().unique(),
    viewedAt: timestamp("viewed_at", { withTimezone: true }),
    /** Soft commitment: an indication only, never a binding subscription. */
    softAmount: amount("soft_amount"),
    softNote: text("soft_note"),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
    declined: boolean("declined").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("coinvest_invitees_offer_email_idx").on(t.offerId, t.email)],
);

/** The investor's hosted pitch form (roundpath.tech/apply/{slug}) and embed settings. */
export const pitchForms = pgTable("pitch_forms", {
  workspaceId: uuid("workspace_id")
    .primaryKey()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  intro: text("intro"),
  accentColor: text("accent_color"),
  logoFileId: uuid("logo_file_id"),
  /** Optional questions shown after the required fields. */
  questions: jsonb("questions").$type<{ id: string; label: string; required: boolean }[]>().notNull().default([]),
  shareScorecardWithFounder: boolean("share_scorecard_with_founder").notNull().default(false),
  active: boolean("active").notNull().default(true),
  updatedAt: updatedAt(),
});

export type ValidationCheck = {
  check: "required_fields" | "file_type" | "domain_resolves" | "email_domain" | "duplicate" | "thesis";
  ok: boolean;
  message: string;
};

/**
 * A pitch application: from the hosted or embedded form, the API, or a RoundPath intro.
 * Created by the founder, held by the investor.
 */
export const applications = pgTable(
  "applications",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    channel: applicationChannel("channel").notNull(),
    status: applicationStatus("status").notNull().default("new"),
    companyName: text("company_name").notNull(),
    website: text("website").notNull(),
    domain: text("domain").notNull(),
    founderName: text("founder_name").notNull(),
    founderEmail: text("founder_email").notNull(),
    stage: companyStage("stage").notNull(),
    sectors: text("sectors").array().notNull().default([]),
    country: text("country").notNull(),
    roundSize: amount("round_size").notNull(),
    currency: text("currency").notNull().default("EUR"),
    oneLiner: text("one_liner").notNull(),
    answers: jsonb("answers").$type<Record<string, string>>().notNull().default({}),
    deckFileId: uuid("deck_file_id").references(() => files.id),
    /** Fields the founder saw and consented to share, with the consent time. */
    consentedFields: text("consented_fields").array().notNull(),
    consentedAt: timestamp("consented_at", { withTimezone: true }).notNull(),
    validation: jsonb("validation").$type<ValidationCheck[]>().notNull().default([]),
    outOfThesis: boolean("out_of_thesis").notNull().default(false),
    duplicateOfId: uuid("duplicate_of_id"),
    fitScore: integer("fit_score"),
    fitBreakdown: jsonb("fit_breakdown").$type<Record<string, unknown>>(),
    scoringStatus: scoringStatus("scoring_status").notNull().default("pending"),
    scoringError: text("scoring_error"),
    scoredAt: timestamp("scored_at", { withTimezone: true }),
    evaluationOrderId: uuid("evaluation_order_id"),
    reviewRequested: boolean("review_requested").notNull().default(false),
    /** The Premium review order when the investor asked RoundPath reviewers to sign the scorecard. */
    reviewOrderId: uuid("review_order_id"),
    /**
     * Whether the founder was told, when applying, that they'd receive their deck scorecard
     * (the form's setting then). Only these founders are sent it.
     */
    scorecardToFounder: boolean("scorecard_to_founder").notNull().default(false),
    passReason: text("pass_reason"),
    dealId: uuid("deal_id"),
    /** Founder's RoundPath workspace when they applied while signed in. */
    founderWorkspaceId: uuid("founder_workspace_id"),
    externalRef: text("external_ref"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("applications_workspace_idx").on(t.workspaceId, t.submittedAt),
    index("applications_domain_idx").on(t.workspaceId, t.domain),
  ],
);
