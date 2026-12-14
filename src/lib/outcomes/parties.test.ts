import { describe, expect, it } from "vitest";
import { countedParty, isPayingSubscription, type ContributorStanding } from "./parties";

const paying: ContributorStanding = {
  workspaceKind: "founder",
  subscription: { plan: "founder_pro", status: "active" },
  ownerId: "user-a",
};

describe("isPayingSubscription", () => {
  it("counts active and past due paid plans", () => {
    expect(isPayingSubscription({ plan: "founder_pro", status: "active" })).toBe(true);
    expect(isPayingSubscription({ plan: "founder_pro", status: "past_due" })).toBe(true);
  });

  it("does not count trials, Free, cancelled or missing subscriptions", () => {
    expect(isPayingSubscription({ plan: "founder_pro", status: "trialing" })).toBe(false);
    expect(isPayingSubscription({ plan: "free", status: "trialing" })).toBe(false);
    expect(isPayingSubscription({ plan: "free", status: "active" })).toBe(false);
    expect(isPayingSubscription({ plan: "founder_pro", status: "canceled" })).toBe(false);
    expect(isPayingSubscription({ plan: "founder_pro", status: "none" })).toBe(false);
    expect(isPayingSubscription(null)).toBe(false);
  });
});

describe("countedParty", () => {
  it("is the owner of a paying founder workspace", () => {
    expect(countedParty(paying)).toBe("user-a");
  });

  it("is the same person for every workspace they own, so they count once", () => {
    const second = { ...paying, subscription: { plan: "founder_pro" as const, status: "past_due" as const } };
    expect(countedParty(second)).toBe(countedParty(paying));
  });

  it("is nobody for a trial or Free founder workspace", () => {
    expect(countedParty({ ...paying, subscription: { plan: "free", status: "trialing" } })).toBeNull();
    expect(countedParty({ ...paying, subscription: null })).toBeNull();
  });

  it("is nobody for an investor workspace, paid or not", () => {
    expect(countedParty({ ...paying, workspaceKind: "investor", subscription: { plan: "investor_fund", status: "active" } })).toBeNull();
  });

  it("is nobody for a workspace without an owner", () => {
    expect(countedParty({ ...paying, ownerId: null })).toBeNull();
  });
});
