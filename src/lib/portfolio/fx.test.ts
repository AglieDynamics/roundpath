import { describe, expect, it } from "vitest";
import { fxRateLabel, needsFx, roundAmount, toVehicleCurrency } from "./fx";
import { daysBetween, isIsoDate, quarterEndOf, quarterEndsBefore, quarterLabel } from "./metrics-calendar";
import { markInForce, multipleOnCost, positionLimitReached, positionsCounted } from "./positions-rules";
import { signedAmount } from "./cash-flows-rules";

describe("amounts and FX", () => {
  it("rounds half away from zero at four decimals without binary drift", () => {
    expect(roundAmount(1.00005)).toBe(1.0001);
    expect(roundAmount(1.005, 2)).toBe(1.01);
    expect(roundAmount(-1.005, 2)).toBe(-1.01);
    expect(roundAmount(0.1 + 0.2)).toBe(0.3);
  });

  it("converts into the vehicle currency", () => {
    expect(toVehicleCurrency(1_000_000, 0.9215)).toBe(921_500);
    expect(toVehicleCurrency(333.33, 1.1)).toBe(366.663);
  });

  it("needs a rate only across currencies", () => {
    expect(needsFx("USD", "EUR")).toBe(true);
    expect(needsFx("EUR", "EUR")).toBe(false);
    expect(fxRateLabel(1.084213)).toBe("1.084213");
  });
});

describe("calendar", () => {
  it("validates real dates", () => {
    expect(isIsoDate("2024-02-29")).toBe(true);
    expect(isIsoDate("2025-02-29")).toBe(false);
    expect(isIsoDate("2025-1-01")).toBe(false);
  });

  it("counts days in UTC", () => {
    expect(daysBetween("2024-03-30", "2024-04-01")).toBe(2);
    expect(daysBetween("2024-04-01", "2024-03-30")).toBe(-2);
    expect(daysBetween("nope", "2024-03-30")).toBeNull();
  });

  it("finds quarter ends", () => {
    expect(quarterEndOf("2024-02-10")).toBe("2024-03-31");
    expect(quarterEndOf("2024-12-31")).toBe("2024-12-31");
    expect(quarterEndsBefore("2024-02-10", "2024-09-30")).toEqual(["2024-03-31", "2024-06-30"]);
    expect(quarterEndsBefore("2024-02-10", "2024-02-11")).toEqual([]);
    expect(quarterLabel("2024-08-01")).toBe("Q3 2024");
  });
});

describe("position rules", () => {
  it("doesn't count converted positions toward the limit", () => {
    expect(positionsCounted(["active", "converted", "exited", "written_off"])).toBe(3);
    expect(positionLimitReached(50, 50)).toBe(true);
    expect(positionLimitReached(49, 50)).toBe(false);
    expect(positionLimitReached(10_000, Infinity)).toBe(false);
  });

  it("finds the mark in force", () => {
    const marks = [
      { id: "a", markedOn: "2024-01-01" },
      { id: "b", markedOn: "2024-06-01" },
      { id: "c", markedOn: "2024-03-01" },
    ];
    expect(markInForce(marks)?.id).toBe("b");
    expect(markInForce(marks, "2024-05-01")?.id).toBe("c");
    expect(markInForce(marks, "2023-12-31")).toBeNull();
  });

  it("computes the multiple on cost", () => {
    expect(multipleOnCost(300, 100)).toBe(3);
    expect(multipleOnCost(300, 0)).toBeNull();
  });

  it("signs ledger amounts from the vehicle's side", () => {
    expect(signedAmount("investment", 100)).toBe(-100);
    expect(signedAmount("proceeds", 100)).toBe(100);
    expect(signedAmount("management_fee", 5)).toBe(-5);
  });
});
