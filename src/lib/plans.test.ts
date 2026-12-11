import { describe, expect, it } from "vitest";
import { annualPrice, PLANS } from "./plans";

describe("plans", () => {
  it("charges ten months for an annual plan", () => {
    expect(annualPrice(PLANS.founder_pro)).toBe(490);
    expect(annualPrice(PLANS.investor_fund)).toBe(3_900);
    expect(annualPrice(PLANS.free)).toBe(0);
  });
});
