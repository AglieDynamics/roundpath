import { describe, expect, it } from "vitest";
import { dealsAwaitingAction, stageCounts } from "./home-rules";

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
