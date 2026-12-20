/**
 * Deal board ordering and the pipeline's filters (kept in the URL, e.g.
 * ?view=table&stage=diligence&sector=AI&owner=none&score=70). Pure; safe for client and server.
 */
import type { DealStage, Sector } from "@/lib/taxonomy";
import { isDealStage, isSector } from "./deals-rules";

export type BoardMove<S extends string> = { id: string; stage: S; index: number | null };

/**
 * Optimistic board move, mirroring the server: the card lands at `index` among the other
 * cards of the destination column, or at its end when index is null.
 */
export function applyBoardMove<S extends string, T extends { id: string; stage: S }>(cards: readonly T[], move: BoardMove<NoInfer<S>>): T[] {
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
export function columnCards<S extends string, T extends { stage: S }>(cards: readonly T[], stage: NoInfer<S>): T[] {
  return cards.filter((c) => c.stage === stage);
}

/** Final order of a column after placing `id` at `index` among the others (null appends). */
export function placeInColumn(otherIds: readonly string[], id: string, index: number | null): string[] {
  const ordered = otherIds.filter((other) => other !== id);
  const at = index === null ? ordered.length : Math.min(Math.max(index, 0), ordered.length);
  ordered.splice(at, 0, id);
  return ordered;
}

export type DealView = "board" | "table";

/** Owner filter value for deals nobody owns. */
export const UNASSIGNED = "none";

export type DealFilters = {
  stage: DealStage | null;
  sector: Sector | null;
  /** A member's user id, or UNASSIGNED. */
  owner: string | null;
  minScore: number | null;
};

export const MIN_SCORE_OPTIONS = [50, 60, 70, 80, 90] as const;

export const NO_DEAL_FILTERS: DealFilters = { stage: null, sector: null, owner: null, minScore: null };

type Query = { get(name: string): string | null };

export function parseDealQuery(query: Query): { view: DealView; filters: DealFilters } {
  const stage = query.get("stage");
  const sector = query.get("sector");
  const owner = query.get("owner")?.trim() || null;
  const score = Number(query.get("score"));
  return {
    view: query.get("view") === "table" ? "table" : "board",
    filters: {
      stage: stage && isDealStage(stage) ? stage : null,
      sector: sector && isSector(sector) ? sector : null,
      owner: owner && owner.length <= 64 ? owner : null,
      minScore: Number.isInteger(score) && score > 0 && score <= 100 ? score : null,
    },
  };
}

/** Query string for a view and filters, without the leading "?"; defaults are left out. */
export function dealQueryString(view: DealView, filters: DealFilters): string {
  const params = new URLSearchParams();
  if (view === "table") params.set("view", "table");
  if (filters.stage) params.set("stage", filters.stage);
  if (filters.sector) params.set("sector", filters.sector);
  if (filters.owner) params.set("owner", filters.owner);
  if (filters.minScore !== null) params.set("score", String(filters.minScore));
  return params.toString();
}

export function hasDealFilters(filters: DealFilters): boolean {
  return filters.stage !== null || filters.sector !== null || filters.owner !== null || filters.minScore !== null;
}

export function matchesDealFilters(
  card: { stage: DealStage; sectors: readonly string[]; ownerId: string | null; fitScore: number | null },
  filters: DealFilters,
): boolean {
  if (filters.stage && card.stage !== filters.stage) return false;
  if (filters.sector && !card.sectors.includes(filters.sector)) return false;
  if (filters.owner === UNASSIGNED && card.ownerId !== null) return false;
  if (filters.owner && filters.owner !== UNASSIGNED && card.ownerId !== filters.owner) return false;
  if (filters.minScore !== null && (card.fitScore === null || card.fitScore < filters.minScore)) return false;
  return true;
}
