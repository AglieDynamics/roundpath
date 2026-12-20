import { describe, expect, it } from "vitest";
import { computeAccess, type SubscriptionState } from "@/lib/entitlements";
import { billingState, planSummary } from "./status";

const NOW = new Date("2026-12-11T12:00:00Z");
const DAY = 86_400_000;

const base: SubscriptionState = {
  plan: "free",
  status: "none",
  seats: 1,
  trialPlan: null,
  trialEndsAt: null,
  trialUsedAt: null,
  readOnlyPlan: null,
  readOnlyUntil: null,
  cancelAtPeriodEnd: false,
  currentPeriodEnd: null,
};

describe("billingState", () => {
  it("reports free, trial and read-only workspaces", () => {
    expect(billingState(computeAccess(base, NOW), false)).toBe("free");
    const trial = computeAccess(
      { ...base, status: "trialing", trialPlan: "founder_pro", trialEndsAt: new Date(NOW.getTime() + 3 * DAY), trialUsedAt: NOW },
      NOW,
    );
    expect(billingState(trial, false)).toBe("trial");
    const readOnly = computeAccess(
      { ...base, status: "canceled", readOnlyPlan: "investor_pro", readOnlyUntil: new Date(NOW.getTime() + 30 * DAY) },
      NOW,
    );
    expect(billingState(readOnly, false)).toBe("read_only");
  });

  it("reports paid states, including a scheduled cancellation", () => {
    const active = computeAccess({ ...base, plan: "investor_pro", status: "active" }, NOW);
    expect(billingState(active, false)).toBe("active");
    expect(billingState(active, true)).toBe("canceling");
    const pastDue = computeAccess({ ...base, plan: "investor_pro", status: "past_due" }, NOW);
    expect(billingState(pastDue, false)).toBe("past_due");
  });
});

describe("planSummary", () => {
  it("names the plan, trial days or read-only state", () => {
    expect(planSummary(computeAccess(base, NOW))).toBe("Free plan");
    const trial = computeAccess(
      { ...base, status: "trialing", trialPlan: "founder_pro", trialEndsAt: new Date(NOW.getTime() + DAY), trialUsedAt: NOW },
      NOW,
    );
    expect(planSummary(trial)).toBe("Founder Pro trial · 1 day left");
    const readOnly = computeAccess(
      { ...base, status: "canceled", readOnlyPlan: "investor_pro", readOnlyUntil: new Date(NOW.getTime() + DAY) },
      NOW,
    );
    expect(planSummary(readOnly)).toBe("Read-only (Investor Pro ended)");
  });
});
