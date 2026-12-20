import { describe, expect, it } from "vitest";
import {
  committedTotal,
  furthestFunnelIndex,
  isOverdue,
  median,
  medianDaysToReply,
  pipelineByStage,
  raiseKpis,
  roundProgress,
  stageConversion,
  summariseRound,
} from "./metrics";

const at = (iso: string) => new Date(iso);

describe("isOverdue", () => {
  it("compares calendar dates", () => {
    expect(isOverdue("2026-12-10", "2026-12-11")).toBe(true);
    expect(isOverdue("2026-12-11", "2026-12-11")).toBe(false);
    expect(isOverdue(null, "2026-12-11")).toBe(false);
  });
});

describe("round totals", () => {
  it("counts committed money only from the Committed column", () => {
    const cards = [
      { stage: "committed" as const, amountCommitted: 250_000 },
      { stage: "committed" as const, amountCommitted: null },
      { stage: "term_sheet" as const, amountCommitted: 500_000 },
      { stage: "committed" as const, amountCommitted: 100_000 },
    ];
    expect(committedTotal(cards)).toBe(350_000);
  });

  it("gives progress as a ratio, or null without a target", () => {
    expect(roundProgress(350_000, 1_000_000)).toBeCloseTo(0.35);
    expect(roundProgress(350_000, null)).toBeNull();
    expect(roundProgress(350_000, 0)).toBeNull();
  });

  it("summarises every column in board order", () => {
    const summary = pipelineByStage([
      { stage: "meeting", amountTargeted: 200_000 },
      { stage: "meeting", amountTargeted: null },
      { stage: "target", amountTargeted: 50_000 },
    ]);
    expect(summary).toHaveLength(8);
    expect(summary[0]).toEqual({ stage: "target", count: 1, targeted: 50_000 });
    expect(summary[3]).toEqual({ stage: "meeting", count: 2, targeted: 200_000 });
    expect(summary[7]).toEqual({ stage: "passed", count: 0, targeted: 0 });
  });
});

describe("raiseKpis", () => {
  it("counts active, engaged and overdue investors", () => {
    const today = "2026-12-11";
    expect(
      raiseKpis(
        [
          { stage: "target", dueDate: null },
          { stage: "deck_sent", dueDate: "2026-12-01" },
          { stage: "meeting", dueDate: "2026-12-20" },
          { stage: "committed", dueDate: "2026-12-02" },
          { stage: "passed", dueDate: "2026-12-01" },
        ],
        today,
      ),
    ).toEqual({ active: 3, meetingOrLater: 2, overdue: 2 });
  });
});

describe("conversion", () => {
  it("finds the furthest stage from the current stage and history", () => {
    expect(furthestFunnelIndex("target", [])).toBe(0);
    expect(furthestFunnelIndex("deck_sent", [{ fromStage: "target", toStage: "deck_sent" }])).toBe(2);
    expect(
      furthestFunnelIndex("passed", [
        { fromStage: "target", toStage: "meeting" },
        { fromStage: "meeting", toStage: "passed" },
      ]),
    ).toBe(3);
    expect(furthestFunnelIndex("intro_requested", [{ fromStage: "diligence", toStage: "intro_requested" }])).toBe(4);
  });

  it("computes conversion between consecutive stages", () => {
    // Four cards: still in Target, reached Deck sent, reached Meeting, reached Committed.
    const rows = stageConversion([0, 2, 3, 6]);
    expect(rows).toHaveLength(6);
    expect(rows[0]).toEqual({ from: "target", to: "intro_requested", reached: 4, advanced: 3, rate: 0.75 });
    expect(rows[2]).toMatchObject({ from: "deck_sent", to: "meeting", reached: 3, advanced: 2 });
    expect(rows[5]).toMatchObject({ from: "term_sheet", to: "committed", reached: 1, advanced: 1, rate: 1 });
  });

  it("leaves the rate empty when nobody reached a stage", () => {
    expect(stageConversion([0, 1]).at(-1)?.rate).toBeNull();
    expect(stageConversion([])[0]?.rate).toBeNull();
  });
});

describe("median days to reply", () => {
  it("takes the middle value, or the mean of the middle two", () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNull();
  });

  it("uses only investors that replied", () => {
    expect(
      medianDaysToReply([
        { firstContactAt: at("2026-12-01T09:00:00Z"), firstReplyAt: at("2026-12-03T09:00:00Z") },
        { firstContactAt: at("2026-12-01T09:00:00Z"), firstReplyAt: at("2026-12-07T09:00:00Z") },
        { firstContactAt: at("2026-12-01T09:00:00Z"), firstReplyAt: at("2026-12-05T09:00:00Z") },
        { firstContactAt: at("2026-12-01T09:00:00Z"), firstReplyAt: null },
        { firstContactAt: null, firstReplyAt: null },
      ]),
    ).toBe(4);
  });

  it("is null when nobody has replied", () => {
    expect(medianDaysToReply([{ firstContactAt: at("2026-12-01T09:00:00Z"), firstReplyAt: null }])).toBeNull();
  });
});

describe("summariseRound", () => {
  it("combines totals, columns, conversion and reply time", () => {
    const contact = at("2026-12-01T09:00:00Z");
    const summary = summariseRound({
      target: 1_000_000,
      today: "2026-12-11",
      cards: [
        { id: "a", stage: "committed", amountTargeted: 300_000, amountCommitted: 250_000, dueDate: null, firstContactAt: contact, firstReplyAt: at("2026-12-03T09:00:00Z") },
        { id: "b", stage: "passed", amountTargeted: null, amountCommitted: null, dueDate: "2026-12-01", firstContactAt: contact, firstReplyAt: at("2026-12-05T09:00:00Z") },
        { id: "c", stage: "target", amountTargeted: 100_000, amountCommitted: null, dueDate: "2026-12-10", firstContactAt: null, firstReplyAt: null },
      ],
      history: new Map([
        ["a", [{ fromStage: "target", toStage: "committed" }]],
        ["b", [{ fromStage: "target", toStage: "meeting" }, { fromStage: "meeting", toStage: "passed" }]],
      ]),
    });
    expect(summary.committed).toBe(250_000);
    expect(summary.progress).toBeCloseTo(0.25);
    expect(summary.kpis).toEqual({ active: 1, meetingOrLater: 1, overdue: 1 });
    expect(summary.byStage.find((s) => s.stage === "committed")?.count).toBe(1);
    expect(summary.conversion[0]).toMatchObject({ reached: 3, advanced: 2 });
    expect(summary.conversion[3]).toMatchObject({ from: "meeting", reached: 2, advanced: 1, rate: 0.5 });
    expect(summary.medianDaysToReply).toBe(3);
    expect(summary.replied).toBe(2);
  });
});
