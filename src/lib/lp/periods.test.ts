import { describe, expect, it } from "vitest";
import { defaultPeriod, monthLabel, parsePeriod, periodAsOf, periodOf, periodStarted, reportablePeriods } from "./periods";

describe("parsePeriod", () => {
  it("reads a quarter with its first and last day and months", () => {
    expect(parsePeriod("2026-Q4")).toEqual({
      id: "2026-Q4",
      year: 2026,
      quarter: 4,
      start: "2026-10-01",
      end: "2026-12-31",
      label: "Q4 2026",
      months: ["2026-10", "2026-11", "2026-12"],
    });
    expect(parsePeriod("2024-Q1")?.end).toBe("2024-03-31");
    expect(parsePeriod("2026-Q2")?.end).toBe("2026-06-30");
  });

  it("rejects anything else", () => {
    for (const bad of ["2026-Q5", "2026-q4", "26-Q4", "2026Q4", "1999-Q1", "", "2026-Q4 "]) expect(parsePeriod(bad)).toBeNull();
  });
});

describe("period helpers", () => {
  it("finds the quarter of a date and the quarters before it", () => {
    expect(periodOf("2026-12-13").id).toBe("2026-Q4");
    expect(periodOf("2026-01-01").id).toBe("2026-Q1");
    expect(reportablePeriods("2026-02-10", 3).map((p) => p.id)).toEqual(["2026-Q1", "2025-Q4", "2025-Q3"]);
    expect(defaultPeriod("2026-12-13").id).toBe("2026-Q3");
  });

  it("takes figures at the quarter end, or today while the quarter runs", () => {
    const q4 = parsePeriod("2026-Q4")!;
    expect(periodAsOf(q4, "2026-12-13")).toBe("2026-12-13");
    expect(periodAsOf(q4, "2027-01-05")).toBe("2026-12-31");
    expect(periodStarted(q4, "2026-09-30")).toBe(false);
    expect(periodStarted(q4, "2026-10-01")).toBe(true);
  });

  it("labels months", () => {
    expect(monthLabel("2026-11")).toBe("Nov 2026");
  });
});
