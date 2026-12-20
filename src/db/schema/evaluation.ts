import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { createdAt, id, updatedAt } from "./columns";
import { files, workspaces } from "./core";
import {
  companyStage,
  evalTier,
  gateId,
  gateStatus,
  messageAuthor,
  orderSource,
  orderState,
} from "./enums";

/** Founder-entered figures that the fixed engine uses for every calculation. */
export type EvaluationInputs = {
  company: string;
  stage: "pre_seed" | "seed" | "series_a" | "series_b" | "growth";
  overlays: string[];
  currency: string;
  roundSize: number | null;
  preMoney: number | null;
  cash: number | null;
  plan: { revenue: (number | null)[]; grossMargin: (number | null)[]; opex: (number | null)[] };
  arrYear1: number | null;
  unit: { arpa: number | null; churn: number | null; cac: number | null };
  peerMultiple: number | null;
  peerMultipleSource: string | null;
  qualitative: Record<string, number>;
};

/**
 * One evaluation order. Snapshot is free, Pro is included with Founder Pro (one a month)
 * or run by investors on inbound decks, Premium is paid per order and human-reviewed.
 */
export const evaluationOrders = pgTable(
  "evaluation_orders",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    orderedBy: text("ordered_by").references(() => user.id, { onDelete: "set null" }),
    source: orderSource("source").notNull().default("founder"),
    /** For inbound scoring: the application or deal this order belongs to. */
    applicationId: uuid("application_id"),
    dealId: uuid("deal_id"),
    tier: evalTier("tier").notNull(),
    state: orderState("state").notNull().default("ordered"),
    companyName: text("company_name").notNull(),
    stage: companyStage("stage").notNull(),
    inputs: jsonb("inputs").$type<EvaluationInputs>(),
    priceCents: integer("price_cents").notNull().default(0),
    currency: text("currency").notNull().default("EUR"),
    /** True when covered by the Founder Pro monthly allowance. */
    includedInPlan: boolean("included_in_plan").notNull().default(false),
    stripeCheckoutSessionId: text("stripe_checkout_session_id").unique(),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    /** Premium delivery promise, from complete material (5 or 10 business days). */
    materialCompleteAt: timestamp("material_complete_at", { withTimezone: true }),
    promisedAt: timestamp("promised_at", { withTimezone: true }),
    /** Clock pauses while a reviewer question waits on the founder. */
    clockPausedAt: timestamp("clock_paused_at", { withTimezone: true }),
    pausedMs: bigint("paused_ms", { mode: "number" }).notNull().default(0),
    /** Free re-review within 60 days of release. */
    rereviewOfOrderId: uuid("rereview_of_order_id"),
    refundCents: integer("refund_cents").notNull().default(0),
    refundReason: text("refund_reason"),
    failureReason: text("failure_reason"),
    releasedAt: timestamp("released_at", { withTimezone: true }),
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("orders_workspace_idx").on(t.workspaceId, t.createdAt),
    index("orders_state_idx").on(t.state, t.promisedAt),
  ],
);

export const orderFiles = pgTable(
  "order_files",
  {
    orderId: uuid("order_id")
      .notNull()
      .references(() => evaluationOrders.id, { onDelete: "cascade" }),
    fileId: uuid("file_id")
      .notNull()
      .references(() => files.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.orderId, t.fileId] })],
);

/** A cited claim extracted from the material: every figure points at file and page. */
export type CitedClaim = {
  id: string;
  dimension: string;
  claim: string;
  quote: string;
  fileId: string;
  fileName: string;
  page: number | null;
  status: "sourced" | "unverified";
};

/**
 * The AI draft and every later version. The released version is the one the review
 * signed; overrides from score_overrides are applied on top when rendering.
 */
export const evaluations = pgTable(
  "evaluations",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => evaluationOrders.id, { onDelete: "cascade" }),
    version: integer("version").notNull().default(1),
    /** Dimension scores, kill-switches, grade and recommendation from the engine. */
    scorecard: jsonb("scorecard").$type<Record<string, unknown>>().notNull(),
    claims: jsonb("claims").$type<CitedClaim[]>().notNull().default([]),
    redFlags: jsonb("red_flags").$type<{ text: string; claimIds: string[] }[]>().notNull().default([]),
    questions: jsonb("questions")
      .$type<{ priority: "P1" | "P2" | "P3"; dimension: string; question: string }[]>()
      .notNull()
      .default([]),
    valuation: jsonb("valuation").$type<Record<string, unknown> | null>(),
    memo: text("memo").notNull(),
    model: text("model").notNull(),
    usage: jsonb("usage").$type<Record<string, number>>(),
    createdAt: createdAt(),
  },
  (t) => [index("evaluations_order_idx").on(t.orderId, t.version)],
);

/** The six human review gates. Each is assigned to a named reviewer on the roster. */
export const reviewGates = pgTable(
  "review_gates",
  {
    orderId: uuid("order_id")
      .notNull()
      .references(() => evaluationOrders.id, { onDelete: "cascade" }),
    gate: gateId("gate").notNull(),
    assigneeId: text("assignee_id").references(() => user.id, { onDelete: "set null" }),
    status: gateStatus("status").notNull().default("pending"),
    dueAt: timestamp("due_at", { withTimezone: true }),
    signedBy: text("signed_by").references(() => user.id, { onDelete: "set null" }),
    signedAt: timestamp("signed_at", { withTimezone: true }),
    notes: text("notes"),
    /** Gate checklist answers and the evidence kept for it. */
    checklist: jsonb("checklist").$type<Record<string, boolean>>().notNull().default({}),
    evidenceFileIds: uuid("evidence_file_ids").array().notNull().default([]),
    /** G5 only: the partner's recommendation in their own words. */
    recommendation: text("recommendation"),
    verdict: text("verdict"),
    sentBackReason: text("sent_back_reason"),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.orderId, t.gate] })],
);

/** Every change to an AI score, with a reason of at least 20 characters. */
export const scoreOverrides = pgTable(
  "score_overrides",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => evaluationOrders.id, { onDelete: "cascade" }),
    dimension: text("dimension").notNull(),
    subScore: text("sub_score").notNull(),
    fromScore: integer("from_score").notNull(),
    toScore: integer("to_score").notNull(),
    reason: text("reason").notNull(),
    byUserId: text("by_user_id")
      .notNull()
      .references(() => user.id),
    gate: gateId("gate").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("overrides_order_idx").on(t.orderId)],
);

/** The order thread: reviewer questions, founder answers, system notes. */
export const orderMessages = pgTable(
  "order_messages",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => evaluationOrders.id, { onDelete: "cascade" }),
    author: messageAuthor("author").notNull(),
    authorId: text("author_id").references(() => user.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    fileIds: uuid("file_ids").array().notNull().default([]),
    isQuestion: boolean("is_question").notNull().default(false),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
    gate: gateId("gate"),
    createdAt: createdAt(),
  },
  (t) => [index("order_messages_order_idx").on(t.orderId, t.createdAt)],
);

/**
 * A released report shared with one investor. contentHash is the SHA-256 of the signed
 * report as released, so the verification page can prove it was not edited.
 */
export const sharedReports = pgTable(
  "shared_reports",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => evaluationOrders.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    raiseInvestorId: uuid("raise_investor_id"),
    recipientLabel: text("recipient_label").notNull(),
    slug: text("slug").notNull().unique(),
    contentHash: text("content_hash").notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("shared_reports_order_idx").on(t.orderId)],
);

export const sharedReportViews = pgTable(
  "shared_report_views",
  {
    id: id(),
    sharedReportId: uuid("shared_report_id")
      .notNull()
      .references(() => sharedReports.id, { onDelete: "cascade" }),
    visitorId: text("visitor_id").notNull(),
    viewedAt: timestamp("viewed_at", { withTimezone: true }).notNull().defaultNow(),
    ip: text("ip"),
  },
  (t) => [index("shared_report_views_idx").on(t.sharedReportId, t.viewedAt)],
);

/** One in ten released reports is re-read by a second partner. */
export const qualitySamples = pgTable("quality_samples", {
  orderId: uuid("order_id")
    .primaryKey()
    .references(() => evaluationOrders.id, { onDelete: "cascade" }),
  secondPartnerId: text("second_partner_id").references(() => user.id, { onDelete: "set null" }),
  /** Grade distance between the released verdict and the second read (0 = agree). */
  gradeDifference: integer("grade_difference"),
  /** The second partner's own grade (A to D), recorded with their read. */
  secondGrade: text("second_grade"),
  notes: text("notes"),
  discussedAt: timestamp("discussed_at", { withTimezone: true }),
  createdAt: createdAt(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
});
