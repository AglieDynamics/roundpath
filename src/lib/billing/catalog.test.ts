import { describe, expect, it } from "vitest";
import {
  extraSeatPrice,
  extraSeatsNeeded,
  planPrice,
  planPriceId,
  plansForKind,
  resolvePriceId,
  seatPriceId,
  seatsForPlan,
  seatShortfall,
  subscriptionTotal,
  type PriceIds,
} from "./catalog";

const ids: PriceIds = {
  plans: {
    founder_pro: { month: "price_fp_m", year: "price_fp_y" },
    investor_pro: { month: "price_ip_m", year: undefined },
    investor_fund: { month: "price_if_m", year: "price_if_y" },
  },
  seat: { month: "price_seat_m", year: "price_seat_y" },
};

describe("price ids", () => {
  it("maps plan prices back to plan and interval", () => {
    expect(resolvePriceId(ids, "price_fp_y")).toEqual({ kind: "plan", plan: "founder_pro", interval: "year" });
    expect(resolvePriceId(ids, "price_if_m")).toEqual({ kind: "plan", plan: "investor_fund", interval: "month" });
  });

  it("maps seat prices to the seat add-on", () => {
    expect(resolvePriceId(ids, "price_seat_y")).toEqual({ kind: "seat", interval: "year" });
  });

  it("returns null for prices that aren't ours", () => {
    expect(resolvePriceId(ids, "price_other")).toBeNull();
  });

  it("looks up price ids and reports missing ones as null", () => {
    expect(planPriceId(ids, "investor_pro", "month")).toBe("price_ip_m");
    expect(planPriceId(ids, "investor_pro", "year")).toBeNull();
    expect(seatPriceId(ids, "month")).toBe("price_seat_m");
  });
});

describe("plans for a workspace kind", () => {
  it("offers Founder Pro to founders and both investor plans to investors", () => {
    expect(plansForKind("founder")).toEqual(["founder_pro"]);
    expect(plansForKind("investor")).toEqual(["investor_pro", "investor_fund"]);
  });
});

describe("seats", () => {
  it("adds purchased seats to the five Investor Fund includes", () => {
    expect(seatsForPlan("investor_fund", 0)).toBe(5);
    expect(seatsForPlan("investor_fund", 3)).toBe(8);
  });

  it("ignores extra seats on plans that don't sell them", () => {
    expect(seatsForPlan("investor_pro", 4)).toBe(1);
    expect(seatsForPlan("founder_pro", 4)).toBe(1);
  });

  it("explains when a plan can't hold the team", () => {
    expect(seatShortfall("investor_fund", 2, 7)).toBeNull();
    expect(seatShortfall("investor_fund", 1, 7)).toBe("7 people are members or invited, so add at least 2 extra seats.");
    expect(seatShortfall("investor_pro", 0, 3)).toBe(
      "Investor Pro includes 1 seat, and 3 people are members or invited. Remove people or revoke invites first.",
    );
    expect(seatShortfall("investor_pro", 0, 1)).toBeNull();
    expect(seatShortfall("founder_pro", 0, 40)).toBeNull();
  });

  it("counts the extra seats a team needs beyond the included ones", () => {
    expect(extraSeatsNeeded("investor_fund", 3)).toBe(0);
    expect(extraSeatsNeeded("investor_fund", 7)).toBe(2);
    expect(extraSeatsNeeded("investor_pro", 7)).toBe(0);
  });
});

describe("prices", () => {
  it("charges ten months for a year", () => {
    expect(planPrice("investor_pro", "month")).toBe(79);
    expect(planPrice("investor_pro", "year")).toBe(790);
    expect(extraSeatPrice("investor_fund", "year")).toBe(590);
    expect(extraSeatPrice("founder_pro", "month")).toBeNull();
  });

  it("totals the plan and its extra seats", () => {
    expect(subscriptionTotal("investor_fund", "month", 2)).toBe(390 + 2 * 59);
    expect(subscriptionTotal("investor_fund", "year", 1)).toBe(3_900 + 590);
    expect(subscriptionTotal("founder_pro", "month", 3)).toBe(49);
  });
});
