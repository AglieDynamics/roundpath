/**
 * Client-side board ordering for optimistic moves. Mirrors the server: a card lands at
 * `index` among the other cards of the destination column, or at its end when index is null.
 */
import type { RaiseStage } from "@/lib/taxonomy";

export type BoardMove = { id: string; stage: RaiseStage; index: number | null };

export function applyBoardMove<T extends { id: string; stage: RaiseStage }>(cards: readonly T[], move: BoardMove): T[] {
  const card = cards.find((c) => c.id === move.id);
  if (!card) return [...cards];
  const rest = cards.filter((c) => c.id !== move.id);
  const column = rest.flatMap((c, i) => (c.stage === move.stage ? [i] : []));
  const moved = { ...card, stage: move.stage };
  const at = move.index === null ? column.length : Math.min(Math.max(move.index, 0), column.length);
  const insertAt = at < column.length ? column[at]! : column.length > 0 ? column[column.length - 1]! + 1 : rest.length;
  return [...rest.slice(0, insertAt), moved, ...rest.slice(insertAt)];
}

/** Cards of one column, in board order. */
export function columnCards<T extends { stage: RaiseStage }>(cards: readonly T[], stage: RaiseStage): T[] {
  return cards.filter((c) => c.stage === stage);
}
