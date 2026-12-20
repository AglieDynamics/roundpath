/**
 * Evaluate tiers, order states and the words every report carries. Pure: safe for client
 * and server.
 */
import type { evaluationOrders } from "@/db/schema";

export type EvaluationTier = (typeof evaluationOrders.$inferSelect)["tier"];
export type OrderState = (typeof evaluationOrders.$inferSelect)["state"];
/** Who an order is for: a founder's own evaluation, an investor's inbound application, or a deal. */
export type OrderSource = (typeof evaluationOrders.$inferSelect)["source"];

/** Tiers a founder orders without paying: Snapshot is free, Pro comes with Founder Pro. */
export const FOUNDER_TIERS = ["snapshot", "pro"] as const satisfies readonly EvaluationTier[];
export type FounderTier = (typeof FOUNDER_TIERS)[number];

export function isFounderTier(value: string | undefined): value is FounderTier {
  return value !== undefined && (FOUNDER_TIERS as readonly string[]).includes(value);
}

/** Every tier on the New evaluation page; Premium is bought per order, by card, on any plan. */
export const ORDERABLE_TIERS = [...FOUNDER_TIERS, "premium"] as const satisfies readonly EvaluationTier[];

export function isOrderableTier(value: string | undefined): value is EvaluationTier {
  return value !== undefined && (ORDERABLE_TIERS as readonly string[]).includes(value);
}

export const PAYMENTS_NOT_READY = "Card payments aren’t set up yet, so Premium can’t be ordered. Snapshot and Pro work as usual.";

/** Why an investor can't buy a human review of an application right now. */
export const REVIEW_PAYMENTS_NOT_READY =
  "Card payments aren’t set up yet, so a human review can’t be bought right now. The AI scorecard works as usual.";

export const TIER_LABEL: Record<EvaluationTier, string> = { snapshot: "Snapshot", pro: "Pro", premium: "Premium" };

export const TIER_SUMMARY: Record<EvaluationTier, string> = {
  snapshot: "Your grade and the top gaps to fix.",
  pro: "The full scorecard, red flags, a valuation range and an IC memo, with every figure cited to its file and page.",
  premium: "Pro, checked and signed by named human reviewers through six review gates.",
};

/** The label every shared AI-only scorecard carries, so nobody reads it as a reviewed report. */
export const AI_SCORECARD_LABEL = "AI scorecard, not reviewed by RoundPath reviewers";

export const EVALUATION_DISCLAIMER =
  "This evaluation is an opinion on the material provided, not investment advice or a valuation for accounting or tax.";

export const PRIVACY_NOTE = "Your uploads are used only for your evaluation and are never used to train models.";

/** The AI draft target, from complete material. */
export const AI_DRAFT_TARGET_MINUTES = 30;

/** Pro evaluations included with Founder Pro per calendar month. */
export const PRO_INCLUDED_PER_MONTH = 1;

export const ORDER_STATE_LABEL: Record<OrderState, string> = {
  ordered: "Reading the material",
  ai_draft: "AI draft ready",
  in_review: "In review",
  questions: "Questions for you",
  released: "Released",
  shared: "Shared",
  withdrawn: "Withdrawn",
  failed: "Failed",
};

/** Orders that no longer count against the monthly allowance. */
export const STATES_OUTSIDE_ALLOWANCE = ["failed", "withdrawn"] as const satisfies readonly OrderState[];

/** The calendar month (UTC) containing `now`: its first moment and the first moment of the next. */
export function calendarMonth(now: Date): { start: Date; end: Date } {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { start, end };
}

/** Pro evaluations left this month, given how many included ones were ordered in it. */
export function proAllowanceLeft(usedThisMonth: number): number {
  return Math.max(0, PRO_INCLUDED_PER_MONTH - usedThisMonth);
}
