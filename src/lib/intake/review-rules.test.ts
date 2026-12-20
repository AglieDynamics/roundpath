import { describe, expect, it } from "vitest";
import type { OrderState } from "@/lib/evaluate/tiers";
import { checkReviewRequest, type ReviewOrderFacts, type ReviewRequestInput } from "./review-rules";

const scored: ReviewRequestInput = { scoringStatus: "scored", scorecardState: "released", deckReady: true, latestReview: null };
const review = (state: OrderState, paid = true): ReviewOrderFacts => ({
  tier: "premium",
  state,
  paidAt: paid ? new Date("2026-12-14T10:00:00Z") : null,
  priceCents: 250_000,
});

describe("checkReviewRequest", () => {
  it("orders a new review of a scored application with its deck", () => {
    expect(checkReviewRequest(scored)).toEqual({ ok: true, next: "new" });
  });

  it("resumes payment for a review ordered and not paid yet", () => {
    const unpaid = review("ordered", false);
    expect(checkReviewRequest({ ...scored, latestReview: unpaid })).toEqual({ ok: true, next: "resume", order: unpaid });
  });

  it("orders again after a withdrawn review", () => {
    expect(checkReviewRequest({ ...scored, latestReview: review("withdrawn") })).toEqual({ ok: true, next: "new" });
  });

  it("refuses while a paid review is under way, once one is released, and after a failed one", () => {
    for (const state of ["ordered", "ai_draft", "in_review", "questions"] as const) {
      expect(checkReviewRequest({ ...scored, latestReview: review(state) })).toMatchObject({ ok: false, reason: expect.stringMatching(/already working/) });
    }
    expect(checkReviewRequest({ ...scored, latestReview: review("released") })).toMatchObject({ ok: false, reason: expect.stringMatching(/already signed/) });
    expect(checkReviewRequest({ ...scored, latestReview: review("failed") })).toMatchObject({ ok: false, reason: expect.stringMatching(/Contact support/) });
  });

  it("needs the deck and a ready scorecard", () => {
    expect(checkReviewRequest({ ...scored, deckReady: false })).toMatchObject({ ok: false, reason: expect.stringMatching(/no deck/) });
    expect(checkReviewRequest({ ...scored, scoringStatus: "scoring" })).toMatchObject({ ok: false });
    expect(checkReviewRequest({ ...scored, scorecardState: "failed" })).toMatchObject({ ok: false });
    expect(checkReviewRequest({ ...scored, scorecardState: null })).toMatchObject({ ok: false });
  });
});
