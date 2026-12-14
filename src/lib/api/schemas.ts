/**
 * Request and response schemas for the public REST API (v1). Requests are validated with
 * them, responses are typed by them, and the OpenAPI document is generated from them, so the
 * three can't drift apart. Pure.
 */
import { z } from "zod";
import { RECOMMENDATIONS } from "@/lib/evaluate/engine";
import { FEATURES, GATES, SIGNALS } from "@/lib/intake/fit-score";
import { applicationFieldsSchema } from "@/lib/intake/fields";
import { API_STATUS_TARGETS, APPLICATION_STATUSES, PASS_REASON_MAX, REPLY_MAX } from "@/lib/intake/triage-rules";
import { COMPANY_STAGES, CURRENCIES, DEAL_STAGES, SECTORS } from "@/lib/taxonomy";
import { WEBHOOK_EVENTS } from "@/lib/webhooks/events";
import { endpointInputSchema } from "@/lib/webhooks/endpoint-input";
import { pageQuerySchema } from "./pagination";

export const apiRegistry = z.registry<{ id: string; description?: string }>();

const isoDateTime = z.iso.datetime({ offset: true });
/** Tolerance for callers' clocks running ahead of ours. */
const CLOCK_SKEW_MS = 5 * 60_000;
const isoDate = z.iso.date();
const money = z.number().nonnegative().max(1e12);
const companyStage = z.enum(COMPANY_STAGES);
const currency = z.enum(CURRENCIES);

export const DEAL_SOURCES = ["roundpath_intro", "pitch_form", "api", "sourcing", "warm_intro", "event", "outbound", "manual"] as const;
export const INSTRUMENTS = ["equity", "safe", "convertible", "token", "other"] as const;
export const MARK_METHODS = ["cost", "last_priced_round", "revenue_multiple", "written_down", "exited", "other"] as const;
export const POSITION_STATUSES = ["active", "converted", "exited", "written_off"] as const;
export const SCORING_STATUSES = ["pending", "scoring", "scored", "failed"] as const;
export const ORDER_STATES = ["ordered", "ai_draft", "in_review", "questions", "released", "shared", "withdrawn", "failed"] as const;
const VALIDATION_CHECKS = ["required_fields", "file_type", "domain_resolves", "email_domain", "duplicate", "thesis"] as const;

// ---------- errors ----------

export const errorSchema = z
  .object({
    error: z.object({
      code: z.enum([
        "invalid_request",
        "unauthorized",
        "forbidden",
        "not_found",
        "conflict",
        "sandbox_missing",
        "payload_too_large",
        "unsupported_media_type",
        "validation_failed",
        "rate_limited",
        "internal_error",
      ]),
      message: z.string(),
      details: z.array(z.object({ field: z.string(), message: z.string() })).optional(),
    }),
  })
  .register(apiRegistry, { id: "Error", description: "Every error response has this shape." });

// ---------- applications ----------

export const consentSchema = z.object({
  fields: z
    .array(z.string().max(80))
    .min(1)
    .max(60)
    .describe("Field keys the founder agreed to share, e.g. companyName, deck, answers.<questionId>."),
  at: isoDateTime
    .refine((at) => Date.parse(at) <= Date.now() + CLOCK_SKEW_MS, "Use the time the founder agreed, not a time in the future")
    .describe("When the founder agreed."),
});

const applicationCreateBase = applicationFieldsSchema.extend({
  consent: consentSchema,
  externalRef: z.string().trim().min(1).max(200).optional().describe("Your own id for this application."),
});

export const applicationCreateJsonSchema = applicationCreateBase
  .extend({ deckUrl: z.url().max(2000).describe("https URL of the PDF deck. Fetched once, up to 50 MB.") })
  .register(apiRegistry, { id: "ApplicationCreate", description: "Submit with a deck URL (application/json)." });

export const applicationCreateMultipartDataSchema = applicationCreateBase.register(apiRegistry, {
  id: "ApplicationCreateData",
  description: "The `data` part of a multipart submission; the PDF goes in the `deck` part.",
});

export const validationCheckSchema = z.object({ check: z.enum(VALIDATION_CHECKS), ok: z.boolean(), message: z.string() });

export const fitBreakdownResponseSchema = z
  .object({
    version: z.number().int(),
    score: z.number().int(),
    thesisSet: z.boolean(),
    gates: z.array(z.object({ gate: z.enum(GATES), passed: z.boolean(), reason: z.string() })),
    capped: z.boolean(),
    features: z.array(z.object({ feature: z.enum(FEATURES), points: z.number(), max: z.number(), reason: z.string() })),
    fit: z.number(),
    confidence: z.object({
      value: z.number(),
      signals: z.array(z.object({ signal: z.enum(SIGNALS), earned: z.number(), weight: z.number() })),
    }),
    evidenceAdjusted: z.number(),
    mutual: z.object({ investor: z.number(), founder: z.number(), reasons: z.array(z.string()) }),
  })
  .register(apiRegistry, { id: "FitBreakdown", description: "How the fit score was reached (Matching Engine layers 1–3 and 6)." });

export const applicationSchema = z
  .object({
    id: z.uuid(),
    channel: z.enum(["form", "api", "intro"]),
    status: z.enum(APPLICATION_STATUSES),
    companyName: z.string(),
    website: z.string(),
    domain: z.string(),
    founderName: z.string(),
    founderEmail: z.string(),
    stage: companyStage,
    sectors: z.array(z.string()),
    country: z.string(),
    roundSize: z.number(),
    currency: z.string(),
    oneLiner: z.string(),
    answers: z.record(z.string(), z.string()),
    deckFileId: z.uuid().nullable(),
    consentedFields: z.array(z.string()),
    consentedAt: isoDateTime,
    validation: z.array(validationCheckSchema),
    outOfThesis: z.boolean(),
    duplicateOfId: z.uuid().nullable(),
    fitScore: z.number().int().nullable(),
    fitBreakdown: fitBreakdownResponseSchema.nullable(),
    scoringStatus: z.enum(SCORING_STATUSES),
    scoringError: z.string().nullable(),
    scoredAt: isoDateTime.nullable(),
    evaluationOrder: z.object({ id: z.uuid(), state: z.enum(ORDER_STATES) }).nullable(),
    passReason: z.string().nullable(),
    dealId: z.uuid().nullable(),
    externalRef: z.string().nullable(),
    submittedAt: isoDateTime,
    updatedAt: isoDateTime,
  })
  .register(apiRegistry, { id: "Application" });

export const applicationReviewSchema = z
  .object({
    orderId: z.uuid(),
    state: z.enum(ORDER_STATES),
    paidAt: isoDateTime.nullable(),
    promisedAt: isoDateTime.nullable().describe("The delivery promise with every pause added, while the review runs."),
    releasedAt: isoDateTime.nullable(),
    grade: z.string().nullable().describe("A, B+, B, C or D, from the signed scorecard once released."),
    score: z.number().int().nullable().describe("Out of 100, as the signed scorecard shows it, once released."),
    recommendation: z.enum(RECOMMENDATIONS).nullable().describe("The signed scorecard's recommendation, once released."),
    verdict: z.enum(RECOMMENDATIONS).nullable().describe("The partner's verdict at gate G5, once released."),
  })
  .register(apiRegistry, {
    id: "ApplicationReview",
    description: "The human review you paid for on an application: RoundPath reviewers check and sign its scorecard.",
  });

export const applicationDetailSchema = applicationSchema
  .extend({ review: applicationReviewSchema.nullable().describe("Null when no human review was paid for.") })
  .register(apiRegistry, { id: "ApplicationDetail", description: "One application with the human review you paid for." });

export const applicationListQuerySchema = pageQuerySchema.extend({
  status: z.enum(APPLICATION_STATUSES).optional(),
  scoreMin: z.coerce.number().int().min(0).max(100).optional(),
  scoreMax: z.coerce.number().int().min(0).max(100).optional(),
  stage: companyStage.optional(),
  sector: z.enum(SECTORS).optional(),
  submittedAfter: isoDate.optional().describe("YYYY-MM-DD, inclusive (UTC)."),
  submittedBefore: isoDate.optional().describe("YYYY-MM-DD, inclusive (UTC)."),
});

export const applicationStatusUpdateSchema = z
  .object({
    status: z.enum(API_STATUS_TARGETS),
    reason: z.string().trim().min(1).max(PASS_REASON_MAX).optional().describe("Required when status is passed. Kept private to your team."),
    founderMessage: z
      .string()
      .trim()
      .min(1)
      .max(REPLY_MAX)
      .optional()
      .describe("Optional email to the founder, sent with the change."),
  })
  .refine((v) => v.status !== "passed" || v.reason !== undefined, { path: ["reason"], message: "Give a reason when passing" })
  .register(apiRegistry, { id: "ApplicationStatusUpdate" });

// ---------- thesis ----------

const thesisFields = {
  stages: z.array(companyStage),
  countries: z.array(z.string().min(2).max(80)).max(120),
  roundMin: money.nullable(),
  roundMax: money.nullable(),
  chequeMin: money.nullable(),
  chequeMax: money.nullable(),
  canLead: z.boolean(),
  capacityPerRound: z.number().int().min(0).max(10_000).nullable(),
  weeklyDigest: z.boolean(),
};

export const thesisSchema = z
  .object({ ...thesisFields, sectors: z.array(z.string()), currency: z.string() })
  .register(apiRegistry, { id: "Thesis" });

export const thesisInputSchema = z
  .object({ ...thesisFields, sectors: z.array(z.enum(SECTORS)), currency })
  .refine((t) => t.roundMin === null || t.roundMax === null || t.roundMin <= t.roundMax, {
    path: ["roundMax"],
    message: "Make roundMax at least roundMin",
  })
  .refine((t) => t.chequeMin === null || t.chequeMax === null || t.chequeMin <= t.chequeMax, {
    path: ["chequeMax"],
    message: "Make chequeMax at least chequeMin",
  })
  .refine((t) => new Set(t.stages).size === t.stages.length && new Set(t.sectors).size === t.sectors.length, {
    path: ["stages"],
    message: "List each stage and sector once",
  })
  .register(apiRegistry, { id: "ThesisUpdate", description: "Replaces the whole thesis. Empty lists and null bounds mean any." });

// ---------- deals ----------

export const dealSchema = z
  .object({
    id: z.uuid(),
    companyName: z.string(),
    website: z.string().nullable(),
    stage: z.enum(DEAL_STAGES),
    companyStage: companyStage.nullable(),
    sectors: z.array(z.string()),
    country: z.string().nullable(),
    roundSize: z.number().nullable(),
    currency: z.string(),
    source: z.enum(DEAL_SOURCES),
    fitScore: z.number().int().nullable(),
    applicationId: z.uuid().nullable(),
    nextStep: z.string().nullable(),
    dueDate: isoDate.nullable(),
    passReason: z.string().nullable(),
    notes: z.string().nullable(),
    stageChangedAt: isoDateTime,
    createdAt: isoDateTime,
  })
  .register(apiRegistry, { id: "Deal" });

export const dealCreateSchema = z
  .object({
    companyName: z.string().trim().min(1).max(120),
    website: z.url().max(300).optional(),
    stage: z.enum(DEAL_STAGES).default("inbound"),
    companyStage: companyStage.optional(),
    sectors: z.array(z.enum(SECTORS)).max(5).default([]),
    country: z.string().trim().min(2).max(80).optional(),
    roundSize: money.optional(),
    currency: currency.default("EUR"),
    nextStep: z.string().trim().max(300).optional(),
    dueDate: isoDate.optional(),
    notes: z.string().trim().max(5000).optional(),
  })
  .register(apiRegistry, { id: "DealCreate" });

export const dealListQuerySchema = pageQuerySchema.extend({ stage: z.enum(DEAL_STAGES).optional() });

// ---------- positions ----------

export const markSchema = z
  .object({
    id: z.uuid(),
    positionId: z.uuid(),
    markedOn: isoDate,
    value: z.number(),
    method: z.enum(MARK_METHODS),
    fxRate: z.number(),
    note: z.string().nullable(),
    createdAt: isoDateTime,
  })
  .register(apiRegistry, { id: "Mark" });

export const positionSchema = z
  .object({
    id: z.uuid(),
    vehicleId: z.uuid(),
    companyId: z.uuid(),
    companyName: z.string(),
    instrument: z.enum(INSTRUMENTS),
    status: z.enum(POSITION_STATUSES),
    currency: z.string(),
    investedOn: isoDate,
    cost: z.number(),
    ownershipPct: z.number().nullable(),
    shares: z.number().nullable(),
    valuationCap: z.number().nullable(),
    discountPct: z.number().nullable(),
    notes: z.string().nullable(),
    marks: z.array(markSchema).describe("Mark history, newest first."),
    createdAt: isoDateTime,
  })
  .register(apiRegistry, { id: "Position" });

export const positionCreateSchema = z
  .object({
    vehicleId: z.uuid(),
    companyId: z.uuid(),
    instrument: z.enum(INSTRUMENTS),
    currency,
    investedOn: isoDate,
    cost: money.positive(),
    fxRate: z.number().positive().max(1e6).default(1),
    ownershipPct: z.number().min(0).max(100).optional(),
    shares: money.optional(),
    valuationCap: money.optional(),
    discountPct: z.number().min(0).max(100).optional(),
    interestPct: z.number().min(0).max(100).optional(),
    maturityOn: isoDate.optional(),
    notes: z.string().trim().max(5000).optional(),
  })
  .register(apiRegistry, { id: "PositionCreate" });

export const markCreateSchema = z
  .object({
    markedOn: isoDate,
    value: money,
    method: z.enum(MARK_METHODS),
    fxRate: z.number().positive().max(1e6).default(1),
    note: z.string().trim().max(2000).optional(),
  })
  .register(apiRegistry, { id: "MarkCreate" });

export const positionListQuerySchema = pageQuerySchema.extend({
  companyId: z.uuid().optional(),
  vehicleId: z.uuid().optional(),
});

// ---------- company updates ----------

export const companyUpdateSchema = z
  .object({
    id: z.uuid(),
    companyId: z.uuid(),
    period: z.string().describe("YYYY-MM"),
    currency: z.string(),
    mrr: z.number().nullable(),
    burn: z.number().nullable(),
    cash: z.number().nullable(),
    runwayMonths: z.number().nullable(),
    headcount: z.number().int().nullable(),
    highlights: z.string().nullable(),
    asks: z.string().nullable(),
    submittedAt: isoDateTime,
  })
  .register(apiRegistry, { id: "CompanyUpdate" });

// ---------- webhooks ----------

export const webhookEndpointSchema = z
  .object({
    id: z.uuid(),
    url: z.string(),
    events: z.array(z.enum(WEBHOOK_EVENTS)),
    active: z.boolean(),
    createdAt: isoDateTime,
  })
  .register(apiRegistry, { id: "WebhookEndpoint" });

export const webhookEndpointCreatedSchema = webhookEndpointSchema
  .extend({ secret: z.string().describe("Signing secret. Shown only in this response.") })
  .register(apiRegistry, { id: "WebhookEndpointCreated" });

export const webhookCreateSchema = endpointInputSchema.register(apiRegistry, { id: "WebhookCreate" });

export function listOf<T extends z.ZodType>(item: T, id: string) {
  return z.object({ data: z.array(item), nextCursor: z.string().nullable() }).register(apiRegistry, { id });
}

export const applicationListSchema = listOf(applicationSchema, "ApplicationList");
export const dealListSchema = listOf(dealSchema, "DealList");
export const positionListSchema = listOf(positionSchema, "PositionList");
export const companyUpdateListSchema = listOf(companyUpdateSchema, "CompanyUpdateList");
export const webhookEndpointListSchema = listOf(webhookEndpointSchema, "WebhookEndpointList");

export type ApplicationResource = z.infer<typeof applicationSchema>;
export type ApplicationReviewResource = z.infer<typeof applicationReviewSchema>;
export type ApplicationDetailResource = z.infer<typeof applicationDetailSchema>;
export type DealResource = z.infer<typeof dealSchema>;
export type PositionResource = z.infer<typeof positionSchema>;
export type MarkResource = z.infer<typeof markSchema>;
export type CompanyUpdateResource = z.infer<typeof companyUpdateSchema>;
export type ThesisResource = z.infer<typeof thesisSchema>;
export type WebhookEndpointResource = z.infer<typeof webhookEndpointSchema>;

// ---------- webhook payloads ----------

function eventSchema<E extends (typeof WEBHOOK_EVENTS)[number], D extends z.ZodType>(event: E, data: D, id: string) {
  return z
    .object({
      id: z.string().describe("Event id, the same for every endpoint that receives it."),
      type: z.literal(event),
      createdAt: isoDateTime,
      livemode: z.boolean().describe("False for events from the sandbox."),
      data,
    })
    .register(apiRegistry, { id });
}

const applicationEventData = z.object({ application: applicationSchema });

export const webhookPayloadSchemas = {
  "application.submitted": eventSchema("application.submitted", applicationEventData, "ApplicationSubmittedEvent"),
  "application.validated": eventSchema("application.validated", applicationEventData, "ApplicationValidatedEvent"),
  "application.scored": eventSchema(
    "application.scored",
    applicationEventData.extend({ review: applicationReviewSchema.nullable().describe("Null when no human review was paid for.") }),
    "ApplicationScoredEvent",
  ),
  "application.reviewed": eventSchema(
    "application.reviewed",
    applicationEventData.extend({ previousStatus: z.enum(APPLICATION_STATUSES) }),
    "ApplicationReviewedEvent",
  ),
  "deal.stage_changed": eventSchema(
    "deal.stage_changed",
    z.object({ deal: dealSchema, previousStage: z.enum(DEAL_STAGES).nullable().describe("Null when the deal was just created.") }),
    "DealStageChangedEvent",
  ),
  "position.marked": eventSchema("position.marked", z.object({ position: positionSchema, mark: markSchema }), "PositionMarkedEvent"),
  "update.received": eventSchema("update.received", z.object({ update: companyUpdateSchema }), "UpdateReceivedEvent"),
} satisfies Record<(typeof WEBHOOK_EVENTS)[number], z.ZodType>;
