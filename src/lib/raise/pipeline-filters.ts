/**
 * Pipeline view and filters, kept in the URL (?view=table&stage=meeting&type=VC+Fund&score=70)
 * so a filtered board can be bookmarked and shared. Pure; safe for client and server.
 */
import type { RaiseStage } from "@/lib/taxonomy";
import { isRaiseStage } from "./stage-rules";

export type PipelineView = "board" | "table";

export type PipelineFilters = {
  stage: RaiseStage | null;
  investorType: string | null;
  minScore: number | null;
};

export const MIN_SCORE_OPTIONS = [50, 60, 70, 80, 90] as const;

export const NO_FILTERS: PipelineFilters = { stage: null, investorType: null, minScore: null };

type Query = { get(name: string): string | null };

export function parsePipelineQuery(query: Query): { view: PipelineView; filters: PipelineFilters } {
  const stage = query.get("stage");
  const investorType = query.get("type")?.trim() || null;
  const score = Number(query.get("score"));
  return {
    view: query.get("view") === "table" ? "table" : "board",
    filters: {
      stage: stage && isRaiseStage(stage) ? stage : null,
      investorType,
      minScore: Number.isInteger(score) && score > 0 && score <= 100 ? score : null,
    },
  };
}

/** Query string for a view and filters, without the leading "?"; defaults are left out. */
export function pipelineQueryString(view: PipelineView, filters: PipelineFilters): string {
  const params = new URLSearchParams();
  if (view === "table") params.set("view", "table");
  if (filters.stage) params.set("stage", filters.stage);
  if (filters.investorType) params.set("type", filters.investorType);
  if (filters.minScore !== null) params.set("score", String(filters.minScore));
  return params.toString();
}

export function hasFilters(filters: PipelineFilters): boolean {
  return filters.stage !== null || filters.investorType !== null || filters.minScore !== null;
}

export function matchesFilters(
  card: { stage: RaiseStage; investorType: string | null; matchScore: number | null },
  filters: PipelineFilters,
): boolean {
  if (filters.stage && card.stage !== filters.stage) return false;
  if (filters.investorType && card.investorType !== filters.investorType) return false;
  if (filters.minScore !== null && (card.matchScore === null || card.matchScore < filters.minScore)) return false;
  return true;
}
