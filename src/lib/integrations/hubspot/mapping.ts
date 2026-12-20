/**
 * The HubSpot pipeline a workspace syncs into and which HubSpot stage each RoundPath deal
 * stage becomes. Stored in integration_connections.sync_cursor as "pipeline" and
 * "stage:<roundpath stage>", next to the account's UI host and currencies. Pure, so the
 * mapping rules are unit-tested; safe for client components.
 */
import { DEAL_STAGES, type DealStage } from "@/lib/taxonomy";
import type { AccountDetails, PipelinesResponse } from "./schemas";

export type StageMapping = Record<DealStage, string>;
export type SyncSettings = { pipelineId: string; stages: StageMapping };
export type AccountInfo = { uiDomain: string | null; currencies: string[] };

export type PipelineStage = { id: string; label: string; isClosed: boolean; probability: number | null };
export type DealPipeline = { id: string; label: string; stages: PipelineStage[] };

type Cursor = Record<string, string>;

const KEY = {
  pipeline: "pipeline",
  stage: (stage: DealStage) => `stage:${stage}`,
  uiDomain: "uiDomain",
  currencies: "currencies",
} as const;

/** The saved pipeline and a stage for every RoundPath stage, or null until both are set. */
export function readSyncSettings(cursor: Cursor | null): SyncSettings | null {
  const pipelineId = cursor?.[KEY.pipeline];
  if (!cursor || !pipelineId) return null;
  const stages: Partial<StageMapping> = {};
  for (const stage of DEAL_STAGES) {
    const id = cursor[KEY.stage(stage)];
    if (!id) return null;
    stages[stage] = id;
  }
  return { pipelineId, stages: stages as StageMapping };
}

export function withSyncSettings(cursor: Cursor | null, settings: SyncSettings): Cursor {
  const next: Cursor = { ...cursor, [KEY.pipeline]: settings.pipelineId };
  for (const stage of DEAL_STAGES) next[KEY.stage(stage)] = settings.stages[stage];
  return next;
}

export function readAccountInfo(cursor: Cursor | null): AccountInfo {
  const currencies = cursor?.[KEY.currencies];
  return {
    uiDomain: cursor?.[KEY.uiDomain] ?? null,
    currencies: currencies ? currencies.split(",").filter(Boolean) : [],
  };
}

/** The account's UI host and every currency deals may use (company currency first). */
export function accountInfoFrom(details: AccountDetails): AccountInfo {
  const currencies = [details.companyCurrency, ...details.additionalCurrencies].map((c) => c.toUpperCase());
  return { uiDomain: details.uiDomain, currencies: [...new Set(currencies)] };
}

export function withAccountInfo(cursor: Cursor | null, info: AccountInfo): Cursor {
  const next: Cursor = { ...cursor, [KEY.currencies]: info.currencies.join(",") };
  if (info.uiDomain) next[KEY.uiDomain] = info.uiDomain;
  return next;
}

/** Live pipelines and stages, without archived ones, in HubSpot's display order. */
export function toDealPipelines(response: PipelinesResponse): DealPipeline[] {
  return response.results
    .filter((pipeline) => !pipeline.archived)
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .map((pipeline) => ({
      id: pipeline.id,
      label: pipeline.label,
      stages: pipeline.stages
        .filter((stage) => !stage.archived)
        .sort((a, b) => a.displayOrder - b.displayOrder)
        .map((stage) => {
          const probability = Number.parseFloat(stage.metadata.probability ?? "");
          return {
            id: stage.id,
            label: stage.label,
            isClosed: stage.metadata.isClosed === "true",
            probability: Number.isFinite(probability) ? probability : null,
          };
        }),
    }));
}

const normalise = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Words in HubSpot stage names that mean the same as a RoundPath stage. */
const LABEL_HINTS: Record<DealStage, readonly string[]> = {
  inbound: ["inbound", "new", "lead", "sourced"],
  screening: ["screening", "screen", "qualified", "first meeting"],
  diligence: ["diligence", "due diligence", "dd"],
  ic: ["ic", "investment committee", "committee"],
  term_sheet: ["term sheet", "terms", "negotiation", "contract"],
  closed: ["closed won", "won", "invested", "closed"],
  passed: ["closed lost", "lost", "passed", "pass", "declined"],
};

function byLabel(stages: readonly PipelineStage[], stage: DealStage, taken: ReadonlySet<string>): PipelineStage | undefined {
  for (const hint of LABEL_HINTS[stage]) {
    const match = stages.find((s) => !taken.has(s.id) && normalise(s.label) === hint);
    if (match) return match;
  }
  return undefined;
}

const OPEN_STAGES = DEAL_STAGES.filter((s) => s !== "closed" && s !== "passed");

/**
 * A starting mapping for a pipeline: matching names first, then HubSpot's closed-won stage
 * for Closed and closed-lost for Passed, then the open stages in order (the last open stage
 * takes any RoundPath stages left over). Null for a pipeline without stages.
 */
export function suggestStageMapping(pipeline: DealPipeline): StageMapping | null {
  const { stages } = pipeline;
  const first = stages[0];
  if (!first) return null;
  const open = stages.filter((s) => !s.isClosed);
  const closed = stages.filter((s) => s.isClosed);
  const taken = new Set<string>();
  const mapping: Partial<StageMapping> = {};
  const assign = (stage: DealStage, target: PipelineStage | undefined) => {
    if (!target) return;
    mapping[stage] = target.id;
    taken.add(target.id);
  };

  for (const stage of DEAL_STAGES) assign(stage, byLabel(stages, stage, taken));
  if (!mapping.closed) assign("closed", closed.find((s) => !taken.has(s.id) && s.probability === 1) ?? closed.find((s) => !taken.has(s.id)));
  if (!mapping.passed) assign("passed", closed.find((s) => !taken.has(s.id) && s.probability === 0) ?? closed.find((s) => !taken.has(s.id)));

  const freeOpen = open.filter((s) => !taken.has(s.id));
  const fallback = open.at(-1) ?? first;
  let next = 0;
  for (const stage of OPEN_STAGES) {
    if (mapping[stage]) continue;
    mapping[stage] = (freeOpen[next++] ?? fallback).id;
  }
  for (const stage of ["closed", "passed"] as const) mapping[stage] ??= (closed.at(-1) ?? fallback).id;
  return mapping as StageMapping;
}

/** The saved mapping when it still fits the pipeline's live stages, or a fresh suggestion. */
export function initialMapping(pipeline: DealPipeline, saved: SyncSettings | null): { mapping: StageMapping | null; replaced: boolean } {
  if (saved && saved.pipelineId === pipeline.id) {
    if (mappingProblems(pipeline, saved.stages).length === 0) return { mapping: saved.stages, replaced: false };
    return { mapping: suggestStageMapping(pipeline), replaced: true };
  }
  return { mapping: suggestStageMapping(pipeline), replaced: false };
}

/** RoundPath stages whose HubSpot stage isn't one of the pipeline's live stages. */
export function mappingProblems(pipeline: DealPipeline, stages: Partial<Record<DealStage, string>>): DealStage[] {
  const ids = new Set(pipeline.stages.map((s) => s.id));
  return DEAL_STAGES.filter((stage) => {
    const id = stages[stage];
    return !id || !ids.has(id);
  });
}
