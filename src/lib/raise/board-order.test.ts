import { describe, expect, it } from "vitest";
import type { RaiseStage } from "@/lib/taxonomy";
import { applyBoardMove, columnCards } from "./board-order";

const card = (id: string, stage: RaiseStage) => ({ id, stage });
const board = [card("a", "target"), card("b", "target"), card("c", "meeting"), card("d", "meeting"), card("e", "passed")];
const ids = (stage: RaiseStage, cards = board) => columnCards(cards, stage).map((c) => c.id);

describe("applyBoardMove", () => {
  it("appends to the destination column when no index is given", () => {
    const next = applyBoardMove(board, { id: "a", stage: "meeting", index: null });
    expect(ids("meeting", next)).toEqual(["c", "d", "a"]);
    expect(ids("target", next)).toEqual(["b"]);
  });

  it("inserts at an index among the other cards", () => {
    expect(ids("meeting", applyBoardMove(board, { id: "a", stage: "meeting", index: 0 }))).toEqual(["a", "c", "d"]);
    expect(ids("meeting", applyBoardMove(board, { id: "a", stage: "meeting", index: 1 }))).toEqual(["c", "a", "d"]);
  });

  it("reorders within a column", () => {
    expect(ids("target", applyBoardMove(board, { id: "a", stage: "target", index: 1 }))).toEqual(["b", "a"]);
    expect(ids("target", applyBoardMove(board, { id: "b", stage: "target", index: 0 }))).toEqual(["b", "a"]);
  });

  it("moves into an empty column and clamps large indexes", () => {
    const next = applyBoardMove(board, { id: "c", stage: "committed", index: 5 });
    expect(ids("committed", next)).toEqual(["c"]);
    expect(next.find((c) => c.id === "c")?.stage).toBe("committed");
    expect(next).toHaveLength(board.length);
  });

  it("leaves the board alone for an unknown card", () => {
    expect(applyBoardMove(board, { id: "zz", stage: "target", index: 0 })).toEqual(board);
  });
});
