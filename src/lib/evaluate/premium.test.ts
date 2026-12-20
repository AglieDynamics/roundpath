import { describe, expect, it } from "vitest";
import {
  applicationReviewSteps,
  awaitingPayment,
  founderGates,
  FORMER_REVIEWER,
  isInvestorReview,
  orderPagePath,
  premiumPriceCents,
  premiumSteps,
  promiseText,
  releasedReview,
  rereviewMismatch,
  withdrawalTerms,
  type GateRow,
  type PremiumStepInput,
} from "./premium";

describe("premium price and promise", () => {
  it("prices by stage: pre-seed, seed, then Series A and later", () => {
    expect(premiumPriceCents("pre_seed")).toBe(150_000);
    expect(premiumPriceCents("seed")).toBe(250_000);
    expect(premiumPriceCents("series_a")).toBe(350_000);
    expect(premiumPriceCents("growth")).toBe(350_000);
  });

  it("promises 5 business days, 10 from Series A", () => {
    expect(promiseText("seed")).toBe("5 business days from complete material");
    expect(promiseText("series_b")).toBe("10 business days from complete material");
  });
});

describe("awaitingPayment", () => {
  const order = { tier: "premium", state: "ordered" as const, paidAt: null, priceCents: 150_000 };

  it("is true for an ordered Premium order that isn't paid", () => {
    expect(awaitingPayment(order)).toBe(true);
  });

  it("is false once paid, for free re-reviews, other tiers and other states", () => {
    expect(awaitingPayment({ ...order, paidAt: new Date() })).toBe(false);
    expect(awaitingPayment({ ...order, priceCents: 0 })).toBe(false);
    expect(awaitingPayment({ ...order, tier: "pro" })).toBe(false);
    expect(awaitingPayment({ ...order, state: "withdrawn" })).toBe(false);
  });
});

describe("withdrawalTerms", () => {
  const paid = { priceCents: 250_000, paidAt: new Date("2026-12-01T10:00:00Z") };

  it("refunds in full before G1 is signed and half after", () => {
    expect(withdrawalTerms(paid, false)).toEqual({ kind: "refund", refundCents: 250_000, share: "full" });
    expect(withdrawalTerms(paid, true)).toEqual({ kind: "refund", refundCents: 125_000, share: "half" });
  });

  it("is a plain cancellation when nothing was paid", () => {
    expect(withdrawalTerms({ priceCents: 250_000, paidAt: null }, false)).toEqual({ kind: "cancel" });
    expect(withdrawalTerms({ priceCents: 0, paidAt: null }, true)).toEqual({ kind: "cancel" });
  });
});

const due = new Date("2026-12-08T10:00:00Z");
const row = (gate: GateRow["gate"], status: GateRow["status"], assigneeId: string | null = `rev-${gate}`): GateRow => ({
  gate,
  status,
  assigneeId,
  signedBy: status === "signed" ? assigneeId : null,
  dueAt: due,
  signedAt: status === "signed" ? new Date("2026-12-03T10:00:00Z") : null,
});

describe("rereviewMismatch", () => {
  const original = { companyName: "Acme Robotics", stage: "seed" as const };

  it("takes the first report's company and stage, written loosely", () => {
    expect(rereviewMismatch(original, { company: "Acme Robotics", stage: "seed" })).toBeNull();
    expect(rereviewMismatch(original, { company: "  acme   robotics ", stage: "seed" })).toBeNull();
  });

  it("refuses another company", () => {
    expect(rereviewMismatch(original, { company: "Globex", stage: "seed" })).toMatch(/Acme Robotics/);
  });

  it("refuses another stage, which would change the price and the promise", () => {
    expect(rereviewMismatch(original, { company: "Acme Robotics", stage: "series_a" })).toMatch(/Seed/);
  });

  it("matches Series C and later to the growth stage the figures use", () => {
    const late = { companyName: "Acme Robotics", stage: "series_c_plus" as const };
    expect(rereviewMismatch(late, { company: "Acme Robotics", stage: "growth" })).toBeNull();
    expect(rereviewMismatch(late, { company: "Acme Robotics", stage: "series_b" })).toMatch(/Series C\+/);
  });
});

describe("founderGates", () => {
  it("lists the six gates by role, with G1 open before any row exists", () => {
    const gates = founderGates([]);
    expect(gates.map((g) => g.gate)).toEqual(["G1", "G2", "G3", "G4", "G5", "G6"]);
    expect(gates[0]).toMatchObject({ status: "open", roleLabel: "Analyst", assigned: false, dueAt: null });
    expect(gates.slice(1).every((g) => g.status === "waiting")).toBe(true);
  });

  it("marks signed gates, the open one with its due date and assignment, and a send-back", () => {
    const gates = founderGates([row("G1", "signed"), row("G2", "signed"), row("G3", "pending")]);
    expect(gates.map((g) => g.status)).toEqual(["signed", "signed", "open", "waiting", "waiting", "waiting"]);
    expect(gates[2]).toMatchObject({ name: "Financial audit", roleLabel: "Financial modeller", dueAt: due, assigned: true });

    const sentBack = founderGates([row("G1", "signed"), row("G2", "sent_back")]);
    expect(sentBack[1]!.status).toBe("sent_back");
  });

  it("never carries reviewer ids", () => {
    const json = JSON.stringify(founderGates([row("G1", "signed"), row("G2", "pending")]));
    expect(json).not.toContain("rev-");
  });
});

describe("releasedReview", () => {
  const releasedAt = new Date("2026-12-10T09:00:00Z");

  it("lists signatures in gate order with the partner's recommendation and verdict", () => {
    const review = releasedReview(
      [
        { gate: "G5", signedAt: new Date("2026-12-09T09:00:00Z"), signerName: "Pat Partner", recommendation: "  Proceed after the consent work.  ", verdict: "conditional" },
        { gate: "G1", signedAt: new Date("2026-12-02T09:00:00Z"), signerName: "Ana Analyst", recommendation: null, verdict: null },
        { gate: "G2", signedAt: null, signerName: null, recommendation: null, verdict: null },
      ],
      releasedAt,
    );
    expect(review.signatures.map((s) => [s.gate, s.signerName, s.roleLabel])).toEqual([
      ["G1", "Ana Analyst", "Analyst"],
      ["G5", "Pat Partner", "Partner"],
    ]);
    expect(review).toMatchObject({ recommendation: "Proceed after the consent work.", verdict: "conditional", verdictLabel: "Conditional", releasedAt });
  });

  it("names deleted signers neutrally and ignores an unknown verdict", () => {
    const review = releasedReview([{ gate: "G5", signedAt: releasedAt, signerName: null, recommendation: "", verdict: "maybe" }], releasedAt);
    expect(review.signatures[0]!.signerName).toBe(FORMER_REVIEWER);
    expect(review).toMatchObject({ recommendation: null, verdict: null, verdictLabel: null });
  });
});

const base: PremiumStepInput = {
  state: "ordered",
  paidAt: null,
  priceCents: 150_000,
  createdAt: new Date("2026-12-01T10:00:00Z"),
  releasedAt: null,
  withdrawnAt: null,
  isRereview: false,
  draftedAt: null,
  questions: { asked: 0, open: 0 },
  openGate: null,
  promise: null,
  activeShares: 0,
};
const states = (input: PremiumStepInput) => Object.fromEntries(premiumSteps(input).map((s) => [s.key, s.state]));

describe("premiumSteps", () => {
  it("waits on payment first", () => {
    expect(states(base)).toEqual({ ordered: "current", draft: "upcoming", review: "upcoming", questions: "upcoming", released: "upcoming", shared: "upcoming" });
  });

  it("drafts once paid, then shows the open gate by role while in review", () => {
    const paid = { ...base, paidAt: new Date("2026-12-01T10:05:00Z") };
    expect(states(paid).draft).toBe("current");
    const [gate] = founderGates([]);
    const reviewing = premiumSteps({ ...paid, state: "in_review", draftedAt: new Date("2026-12-01T10:20:00Z"), openGate: gate! });
    expect(reviewing.find((s) => s.key === "review")).toMatchObject({ state: "current", detail: "G1 Scoping · Analyst" });
  });

  it("pauses the review while questions wait on the founder", () => {
    const steps = states({ ...base, paidAt: new Date(), state: "questions", draftedAt: new Date(), questions: { asked: 2, open: 1 } });
    expect(steps.review).toBe("paused");
    expect(steps.questions).toBe("current");
  });

  it("completes on release and share", () => {
    const steps = premiumSteps({
      ...base,
      paidAt: new Date(),
      state: "shared",
      draftedAt: new Date(),
      releasedAt: new Date("2026-12-08T10:00:00Z"),
      questions: { asked: 1, open: 0 },
      activeShares: 2,
    });
    expect(steps.every((s) => s.state === "done")).toBe(true);
    expect(steps.at(-1)!.detail).toBe("2 active links");
  });

  it("treats a free re-review as ordered without payment", () => {
    const steps = premiumSteps({ ...base, priceCents: 0, isRereview: true });
    expect(steps[0]).toMatchObject({ state: "done" });
    expect(steps[0]!.detail).toMatch(/^Free re-review/);
    expect(steps[1]!.state).toBe("current");
  });
});

describe("where an order is followed", () => {
  const order = { id: "6f0c1a52-6b7e-4f39-9b8f-2a4c1d1e0b11", applicationId: null };

  it("sends founders to their order page", () => {
    expect(orderPagePath("acme", { ...order, source: "founder" })).toBe(`/w/acme/raise/evaluations/${order.id}`);
    expect(isInvestorReview({ source: "founder", applicationId: null })).toBe(false);
  });

  it("sends investors to the application they asked a review of", () => {
    const review = { ...order, source: "inbound_application" as const, applicationId: "0d6c2f9e-3a1b-4c55-8e2d-7f9a1b3c5d70" };
    expect(orderPagePath("northfield", review)).toBe("/w/northfield/portfolio/applications/0d6c2f9e-3a1b-4c55-8e2d-7f9a1b3c5d70");
    expect(isInvestorReview(review)).toBe(true);
  });
});

describe("applicationReviewSteps", () => {
  it("follows the Premium steps without sharing", () => {
    const steps = applicationReviewSteps(base);
    expect(steps.map((step) => step.key)).toEqual(["ordered", "draft", "review", "questions", "released"]);
    expect(steps[0]).toMatchObject({ state: "current", detail: "Waiting for payment" });
  });
});
