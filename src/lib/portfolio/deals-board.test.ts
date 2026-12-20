import { describe, expect, it } from "vitest";
import type { DealStage } from "@/lib/taxonomy";
import {
  applyBoardMove,
  columnCards,
  dealQueryString,
  hasDealFilters,
  matchesDealFilters,
  NO_DEAL_FILTERS,
  parseDealQuery,
  placeInColumn,
  UNASSIGNED,
} from "./deals-board";

const card = (id: string, stage: DealStage) => ({ id, stage });
const board = [card("a", "inbound"), card("b", "inbound"), card("c", "diligence"), card("d", "diligence"), card("e", "passed")];
const ids = (stage: DealStage, cards = board) => columnCards(cards, stage).map((c) => c.id);

describe("applyBoardMove", () => {
  it("appends to the destination column when no index is given", () => {
    const next = applyBoardMove(board, { id: "a", stage: "diligence", index: null });
    expect(ids("diligence", next)).toEqual(["c", "d", "a"]);
    expect(ids("inbound", next)).toEqual(["b"]);
  });

  it("inserts at an index among the other cards and reorders within a column", () => {
    expect(ids("diligence", applyBoardMove(board, { id: "a", stage: "diligence", index: 1 }))).toEqual(["c", "a", "d"]);
    expect(ids("inbound", applyBoardMove(board, { id: "b", stage: "inbound", index: 0 }))).toEqual(["b", "a"]);
  });

  it("moves into an empty column and clamps large indexes", () => {
    const next = applyBoardMove(board, { id: "c", stage: "ic", index: 9 });
    expect(ids("ic", next)).toEqual(["c"]);
    expect(next).toHaveLength(board.length);
  });

  it("leaves the board alone for an unknown card", () => {
    expect(applyBoardMove(board, { id: "zz", stage: "inbound", index: 0 })).toEqual(board);
  });
});

describe("placeInColumn", () => {
  it("places the card among the others, appending when no index is given", () => {
    expect(placeInColumn(["x", "y"], "a", 0)).toEqual(["a", "x", "y"]);
    expect(placeInColumn(["x", "y"], "a", null)).toEqual(["x", "y", "a"]);
    expect(placeInColumn(["x", "y"], "a", 7)).toEqual(["x", "y", "a"]);
  });

  it("ignores the card itself in the list of others", () => {
    expect(placeInColumn(["x", "a", "y"], "a", 2)).toEqual(["x", "y", "a"]);
  });
});

describe("deal filters", () => {
  const query = (qs: string) => new URLSearchParams(qs);

  it("reads valid filters from the query and drops unknown values", () => {
    expect(parseDealQuery(query("view=table&stage=ic&sector=AI&owner=user_1&score=70"))).toEqual({
      view: "table",
      filters: { stage: "ic", sector: "AI", owner: "user_1", minScore: 70 },
    });
    expect(parseDealQuery(query("view=grid&stage=meeting&sector=Space&score=140"))).toEqual({ view: "board", filters: NO_DEAL_FILTERS });
  });

  it("round-trips through the query string, leaving defaults out", () => {
    const filters = { stage: "screening" as const, sector: "Fintech" as const, owner: UNASSIGNED, minScore: 60 };
    expect(parseDealQuery(query(dealQueryString("board", filters)))).toEqual({ view: "board", filters });
    expect(dealQueryString("board", NO_DEAL_FILTERS)).toBe("");
    expect(hasDealFilters(NO_DEAL_FILTERS)).toBe(false);
  });

  it("matches stage, sector, owner and minimum score", () => {
    const deal = { stage: "diligence" as const, sectors: ["AI", "Fintech"], ownerId: "u1", fitScore: 72 };
    expect(matchesDealFilters(deal, { ...NO_DEAL_FILTERS, sector: "AI", owner: "u1", minScore: 70 })).toBe(true);
    expect(matchesDealFilters(deal, { ...NO_DEAL_FILTERS, stage: "ic" })).toBe(false);
    expect(matchesDealFilters(deal, { ...NO_DEAL_FILTERS, owner: UNASSIGNED })).toBe(false);
    expect(matchesDealFilters({ ...deal, ownerId: null }, { ...NO_DEAL_FILTERS, owner: UNASSIGNED })).toBe(true);
    expect(matchesDealFilters({ ...deal, fitScore: null }, { ...NO_DEAL_FILTERS, minScore: 50 })).toBe(false);
  });
});
