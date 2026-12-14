/**
 * When an investor may ask RoundPath reviewers to check and sign an application's scorecard:
 * a Premium review of the deck, paid by the investor's workspace. Pure: shared by the
 * application page, its actions and tests.
 */
import { awaitingPayment } from "@/lib/evaluate/premium";
import type { OrderState } from "@/lib/evaluate/tiers";

/** The application's latest requested review, as these rules read it. */
export type ReviewOrderFacts = { tier: string; state: OrderState; paidAt: Date | null; priceCents: number };

export type ReviewRequestInput<T extends ReviewOrderFacts = ReviewOrderFacts> = {
  scoringStatus: "pending" | "scoring" | "scored" | "failed";
  /** The state of the application's AI scorecard order, or null without one. */
  scorecardState: OrderState | null;
  deckReady: boolean;
  latestReview: T | null;
};

/** "new" orders a review; "resume" pays for `order`, the one already ordered and not paid yet. */
export type ReviewRequestCheck<T extends ReviewOrderFacts = ReviewOrderFacts> =
  | { ok: true; next: "new" }
  | { ok: true; next: "resume"; order: T }
  | { ok: false; reason: string };

/** A paid review in these states is still being worked on: drafted, reviewed or waiting on questions. */
export const REVIEW_UNDER_WAY: ReadonlySet<OrderState> = new Set(["ordered", "ai_draft", "in_review", "questions"]);
const SCORECARD_READY: ReadonlySet<OrderState> = new Set(["released", "shared"]);

export function checkReviewRequest<T extends ReviewOrderFacts>(input: ReviewRequestInput<T>): ReviewRequestCheck<T> {
  const latest = input.latestReview;
  if (latest && awaitingPayment(latest)) return { ok: true, next: "resume", order: latest };
  if (latest && REVIEW_UNDER_WAY.has(latest.state)) return { ok: false, reason: "RoundPath reviewers are already working on this application." };
  if (latest && SCORECARD_READY.has(latest.state)) return { ok: false, reason: "RoundPath reviewers already signed this application’s scorecard." };
  if (latest?.state === "failed") {
    return { ok: false, reason: "The last review couldn’t start. Contact support and the review team restarts it with the same deck." };
  }
  if (!input.deckReady) return { ok: false, reason: "There’s no deck on this application to review." };
  if (input.scoringStatus !== "scored" || !input.scorecardState || !SCORECARD_READY.has(input.scorecardState)) {
    return { ok: false, reason: "Reviewers start from the scorecard. Request a review once it’s ready." };
  }
  return { ok: true, next: "new" };
}
