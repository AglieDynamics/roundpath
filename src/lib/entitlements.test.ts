import { describe, expect, it } from "vitest";
import { canUse, canView, computeAccess, planWithFeature, type SubscriptionState } from "./entitlements";

const NOW = new Date("2026-12-11T12:00:00Z");
const days = (n: number) => new Date(NOW.getTime() + n * 86_400_000);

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

describe("computeAccess", () => {
  it("treats a missing subscription as free with a trial available", () => {
    const a = computeAccess(null, NOW);
    expect(a.mode).toBe("free");
    expect(a.canStartTrial).toBe(true);
    expect(a.limits.shortlist).toBe(25);
    expect(canView(a, "raise_crm")).toBe(false);
  });

  it("gives full access during a trial and counts the days left", () => {
    const a = computeAccess(
      { ...base, status: "trialing", trialPlan: "founder_pro", trialEndsAt: days(13.5), trialUsedAt: days(-0.5) },
      NOW,
    );
    expect(a.mode).toBe("full");
    expect(a.plan).toBe("founder_pro");
    expect(a.trial?.daysLeft).toBe(14);
    expect(canUse(a, "raise_crm")).toBe(true);
    expect(canUse(a, "portfolio")).toBe(false);
  });

  it("makes an expired trial read-only for 90 days, then free", () => {
    const trial = { ...base, status: "trialing" as const, trialPlan: "founder_pro" as const, trialUsedAt: days(-20) };
    const justExpired = computeAccess({ ...trial, trialEndsAt: days(-6) }, NOW);
    expect(justExpired.mode).toBe("read_only");
    expect(canView(justExpired, "raise_crm")).toBe(true);
    expect(canUse(justExpired, "raise_crm")).toBe(false);
    expect(justExpired.canStartTrial).toBe(false);

    const longExpired = computeAccess({ ...trial, trialEndsAt: days(-91) }, NOW);
    expect(longExpired.mode).toBe("free");
    expect(longExpired.canStartTrial).toBe(false);
  });

  it("keeps access while a payment is past due", () => {
    const a = computeAccess({ ...base, plan: "investor_pro", status: "past_due" }, NOW);
    expect(a.mode).toBe("full");
    expect(a.limits.positions).toBe(50);
  });

  it("honours read-only access after a cancelled subscription", () => {
    const a = computeAccess(
      { ...base, plan: "free", status: "canceled", readOnlyPlan: "investor_fund", readOnlyUntil: days(30) },
      NOW,
    );
    expect(a.mode).toBe("read_only");
    expect(canView(a, "lp_reporting")).toBe(true);
    expect(canUse(a, "lp_reporting")).toBe(false);
  });

  it("counts included and purchased seats", () => {
    expect(computeAccess({ ...base, plan: "investor_fund", status: "active", seats: 8 }, NOW).seats).toBe(8);
    expect(computeAccess({ ...base, plan: "investor_fund", status: "active", seats: 1 }, NOW).seats).toBe(5);
    expect(computeAccess({ ...base, plan: "founder_pro", status: "active" }, NOW).seats).toBeNull();
  });
});

describe("planWithFeature", () => {
  it("points each workspace kind at its cheapest plan with the feature", () => {
    expect(planWithFeature("founder", "raise_crm")).toBe("founder_pro");
    expect(planWithFeature("investor", "portfolio")).toBe("investor_pro");
    expect(planWithFeature("investor", "api")).toBe("investor_fund");
    expect(planWithFeature("founder", "portfolio")).toBeNull();
  });
});
