import { describe, expect, it } from "vitest";
import { hasFilters, matchesFilters, NO_FILTERS, parsePipelineQuery, pipelineQueryString } from "./pipeline-filters";

describe("parsePipelineQuery", () => {
  it("defaults to the board with no filters", () => {
    expect(parsePipelineQuery(new URLSearchParams(""))).toEqual({ view: "board", filters: NO_FILTERS });
  });

  it("reads the view and every filter", () => {
    expect(parsePipelineQuery(new URLSearchParams("view=table&stage=meeting&type=VC+Fund&score=70"))).toEqual({
      view: "table",
      filters: { stage: "meeting", investorType: "VC Fund", minScore: 70 },
    });
  });

  it("ignores values it does not recognise", () => {
    expect(parsePipelineQuery(new URLSearchParams("view=grid&stage=closed&type=%20&score=abc"))).toEqual({
      view: "board",
      filters: NO_FILTERS,
    });
    expect(parsePipelineQuery(new URLSearchParams("score=150")).filters.minScore).toBeNull();
    expect(parsePipelineQuery(new URLSearchParams("score=0")).filters.minScore).toBeNull();
  });
});

describe("pipelineQueryString", () => {
  it("round-trips through the parser", () => {
    const filters = { stage: "deck_sent" as const, investorType: "Angel Network", minScore: 60 };
    const qs = pipelineQueryString("table", filters);
    expect(parsePipelineQuery(new URLSearchParams(qs))).toEqual({ view: "table", filters });
  });

  it("is empty for the default view", () => {
    expect(pipelineQueryString("board", NO_FILTERS)).toBe("");
  });
});

describe("matchesFilters", () => {
  const card = { stage: "meeting" as const, investorType: "VC Fund", matchScore: 72 };

  it("passes every card without filters", () => {
    expect(hasFilters(NO_FILTERS)).toBe(false);
    expect(matchesFilters(card, NO_FILTERS)).toBe(true);
  });

  it("filters by stage, type and minimum score", () => {
    expect(matchesFilters(card, { ...NO_FILTERS, stage: "target" })).toBe(false);
    expect(matchesFilters(card, { ...NO_FILTERS, investorType: "Accelerator" })).toBe(false);
    expect(matchesFilters(card, { ...NO_FILTERS, minScore: 70 })).toBe(true);
    expect(matchesFilters(card, { ...NO_FILTERS, minScore: 80 })).toBe(false);
  });

  it("drops unscored cards when a minimum score is set", () => {
    expect(matchesFilters({ ...card, matchScore: null }, { ...NO_FILTERS, minScore: 50 })).toBe(false);
  });
});
