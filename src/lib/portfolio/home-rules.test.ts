import { describe, expect, it } from "vitest";
import { dealsAwaitingAction, expectedPeriod, isUpdateOverdue, periodLabel, stageCounts } from "./home-rules";

describe("stageCounts", () => {
  it("counts deals in every stage, including empty ones", () => {
    expect(stageCounts([{ stage: "inbound" }, { stage: "inbound" }, { stage: "ic" }])).toEqual({
      inbound: 2,
      screening: 0,
      diligence: 0,
      ic: 1,
      term_sheet: 0,
      closed: 0,
      passed: 0,
    });
  });
});

describe("dealsAwaitingAction", () => {
  it("keeps open deals overdue or due within a week, most urgent first", () => {
    const deals = [
      { id: "later", stage: "screening" as const, dueDate: "2026-12-30" },
      { id: "soon", stage: "diligence" as const, dueDate: "2026-12-18" },
      { id: "overdue", stage: "ic" as const, dueDate: "2026-12-01" },
      { id: "closed", stage: "closed" as const, dueDate: "2026-12-01" },
      { id: "none", stage: "inbound" as const, dueDate: null },
    ];
    expect(dealsAwaitingAction(deals, "2026-12-12").map((d) => d.id)).toEqual(["overdue", "soon"]);
  });
});

describe("monthly updates", () => {
  it("expects last month's update after the 10th, and the month before until then", () => {
    expect(expectedPeriod("2026-12-12")).toBe("2026-11");
    expect(expectedPeriod("2026-12-10")).toBe("2026-10");
    expect(expectedPeriod("2027-01-20")).toBe("2026-12");
  });

  const company = { updatesEnabled: true, latestPeriod: "2026-10", createdAt: new Date(2026, 5, 1) };

  it("flags companies missing the expected update", () => {
    expect(isUpdateOverdue(company, "2026-12-12")).toBe(true);
    expect(isUpdateOverdue({ ...company, latestPeriod: "2026-11" }, "2026-12-12")).toBe(false);
    expect(isUpdateOverdue({ ...company, latestPeriod: null }, "2026-12-12")).toBe(true);
  });

  it("skips companies with updates off or added after the month ended", () => {
    expect(isUpdateOverdue({ ...company, updatesEnabled: false }, "2026-12-12")).toBe(false);
    expect(isUpdateOverdue({ ...company, latestPeriod: null, createdAt: new Date(2026, 11, 2) }, "2026-12-12")).toBe(false);
  });
});

describe("periodLabel", () => {
  it("names the month", () => {
    expect(periodLabel("2026-10")).toBe("October 2026");
  });
});
