/**
 * Turns a stored evaluation into what the scorecard renders. The engine is re-run on the
 * stored figures and judgement with reviewer score overrides applied on top, so a changed
 * sub-score moves the dimension, the grade and the memo together. Snapshot views carry the
 * grade and top gaps only (`detail` is null). Pure: safe for tests.
 */
import { z } from "zod";
import type { evaluations, scoreOverrides } from "@/db/schema";
import type { CitedClaim, EvaluationInputs } from "@/db/schema/evaluation";
import { COMPANY_STAGE_LABEL } from "@/lib/taxonomy";
import { citationLabel, isUnreadEntry } from "./claims";
import {
  aggregate,
  cappedScore,
  criterion,
  DATA_STATUS_LABEL,
  DIMENSION_IDS,
  EVIDENCE_STATUS_LABEL,
  evaluateRound,
  KILL_SWITCH_IDS,
  KILL_SWITCH_OUTCOME_LABEL,
  KILL_SWITCHES,
  READER_KILL_SWITCH_IDS,
  RECOMMENDATION_LABEL,
  topGaps,
  type BearCase,
  type Confidence,
  type DataStatus,
  type DimensionId,
  type EngineResult,
  type EvidenceStatus,
  type FundReturnTest,
  type Grade,
  type InputStage,
  type KillSwitchId,
  type KillSwitchOutcome,
  type Metrics,
  type Recommendation,
  type Valuation,
} from "./engine";
import { evaluationInputsSchema } from "./inputs";
import { composeMemo, gapLine, memoText, reviewLabel, type MemoDocument } from "./memo";
import type { ClaimToVerify, FigureSources } from "./model-output";
import { EVALUATION_DISCLAIMER, TIER_LABEL, type EvaluationTier } from "./tiers";

export type EvaluationRow = typeof evaluations.$inferSelect;
export type ScoreOverrideRow = Pick<
  typeof scoreOverrides.$inferSelect,
  "dimension" | "subScore" | "fromScore" | "toScore" | "reason" | "gate" | "createdAt"
>;

// ---------- what the pipeline stores in evaluations.scorecard ----------

const ids = z.array(z.string());
const subScoreSchema = z.object({
  id: z.string(),
  score: z.number().nullable(),
  dataStatus: z.enum(["present", "absent_expected", "absent_not_expected", "inconsistent"]),
  status: z.enum(["claimed", "derived", "verified"]),
  evidence: z.string(),
  claimIds: ids,
});
const killSwitchResultSchema = z.object({
  result: z.enum(["pass", "fail", "untested", "not_applicable"]),
  evidence: z.string(),
  claimIds: ids,
});

export const SCORECARD_VERSION = 1;

/** The parts of the stored scorecard the view needs; `result` is kept for API consumers. */
export const storedScorecardSchema = z.object({
  version: z.literal(SCORECARD_VERSION),
  tier: z.enum(["snapshot", "pro", "premium"]),
  inputs: evaluationInputsSchema,
  inputsOrigin: z.enum(["founder", "material"]),
  figureSources: z.record(z.string(), z.string()),
  fundLens: z.object({ cheque: z.number(), entryOwnership: z.number(), targetMultiple: z.number(), dilutionPerRound: z.number() }),
  judgement: z.object({
    dimensions: z.record(
      z.enum(DIMENSION_IDS),
      z.object({ confidence: z.enum(["high", "medium", "low"]), subScores: z.array(subScoreSchema), strengths: z.array(z.string()) }),
    ),
    killSwitches: z.partialRecord(z.enum(READER_KILL_SWITCH_IDS), killSwitchResultSchema),
  }),
  unstableDimensions: z.array(z.enum(DIMENSION_IDS)),
  claimsToVerify: z.array(z.object({ claimId: z.string(), reason: z.string() })),
});

/** evaluations.scorecard as written by the pipeline (inputs already checked by evaluationInputsSchema). */
export type StoredScorecard = Omit<z.input<typeof storedScorecardSchema>, "inputs"> & {
  inputs: z.output<typeof evaluationInputsSchema>;
  /** The engine result when the draft was made, before any reviewer override. */
  result: EngineResult;
};

// ---------- the view ----------

export type CitationView = { claimId: string; fileId: string; fileName: string; page: number | null; label: string };

export type SubScoreView = {
  id: string;
  name: string;
  anchors: { strong: string; adequate: string; weak: string };
  /** As judged (or overridden); null only when the engine could not set it. */
  score: number | null;
  /** The score after the missing-data cap, which is what counts. */
  countedScore: number;
  capped: boolean;
  overridden: boolean;
  dataStatus: DataStatus;
  dataStatusLabel: string;
  status: EvidenceStatus;
  statusLabel: string;
  evidence: string;
  citations: CitationView[];
};

export type DimensionView = {
  id: DimensionId;
  name: string;
  /** Share of the total, 0 to 1. */
  weight: number;
  /** Out of 100. */
  score: number;
  confidence: Confidence;
  /** The two scoring runs disagreed by more than 10 points. */
  unstable: boolean;
  strengths: string[];
  subScores: SubScoreView[];
};

export type KillSwitchView = {
  id: KillSwitchId;
  label: string;
  effect: "force_pass" | "cap_at_c";
  result: KillSwitchOutcome;
  resultLabel: string;
  evidence: string;
  citations: CitationView[];
};

export type GapView = { key: string; text: string; severity: "fail" | "gap"; citations: CitationView[] };

export type ClaimView = CitedClaim & { label: string };

export type FigureView = {
  label: string;
  value: number;
  format: "money" | "thousands" | "fraction" | "multiple";
  /** Null when the founder entered the figure. */
  citation: CitationView | null;
};

export type OverrideView = {
  dimension: DimensionId;
  criterionId: string;
  criterionName: string;
  from: number;
  to: number;
  reason: string;
  gate: string;
  at: Date;
};

export type EvaluationDetail = {
  dimensions: DimensionView[];
  killSwitches: KillSwitchView[];
  metrics: Metrics;
  bearCase: BearCase | null;
  fundReturn: FundReturnTest | null;
  valuation: Valuation | null;
  valuationMissing: "no_multiple" | "no_plan" | null;
  redFlags: { text: string; citations: CitationView[] }[];
  claimsToVerify: { claim: ClaimView; reason: string }[];
  questions: { priority: "P1" | "P2" | "P3"; dimension: string; dimensionName: string | null; question: string }[];
  /** The claims register, without the entries for unread files. */
  claims: ClaimView[];
  figures: FigureView[];
  inputsOrigin: "founder" | "material";
  overrides: OverrideView[];
};

export type EvaluationView = {
  evaluationId: string;
  orderId: string;
  version: number;
  createdAt: Date;
  /** The model or models that served the draft. */
  model: string;
  tier: EvaluationTier;
  tierLabel: string;
  reviewLabel: string;
  company: string;
  stage: InputStage;
  stageLabel: string;
  currency: string;
  grade: Grade;
  recommendation: Recommendation;
  recommendationLabel: string;
  /** Confidence-adjusted score out of 100; sets the grade. */
  score: number;
  weightedScore: number;
  lowConfidenceCount: number;
  /** Why the grade or recommendation was held down. */
  notes: string[];
  topGaps: GapView[];
  /** Files, or parts of files, that weren't read: one entry each, by its register id. */
  unread: { id: string; fileId: string; fileName: string; reason: string }[];
  /** Everything beyond the grade and top gaps; null for Snapshot. */
  detail: EvaluationDetail | null;
  memo: MemoDocument;
  memoText: string;
  disclaimer: string;
};

function isDimensionId(value: string): value is DimensionId {
  return (DIMENSION_IDS as readonly string[]).includes(value);
}

/**
 * Applies reviewer overrides in the order they were made, then re-aggregates. An override
 * also replaces an engine-set score (3.5, 6.4). Overrides for unknown criteria are ignored.
 */
function applyOverrides(
  result: EngineResult,
  overrides: readonly ScoreOverrideRow[],
): { result: EngineResult; applied: OverrideView[]; overridden: Set<string> } {
  const sorted = [...overrides].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const applied: OverrideView[] = [];
  const overridden = new Set<string>();
  const dimensions = structuredClone(result.dimensions);
  for (const o of sorted) {
    if (!isDimensionId(o.dimension)) continue;
    const sub = dimensions[o.dimension].subScores.find((s) => s.id === o.subScore);
    if (!sub) continue;
    // A reviewer's score is final: it replaces the judged score and lifts the missing-data cap.
    sub.score = o.toScore;
    sub.dataStatus = "present";
    overridden.add(`${o.dimension}|${o.subScore}`);
    applied.push({
      dimension: o.dimension,
      criterionId: o.subScore,
      criterionName: criterion(o.dimension, o.subScore)?.name ?? o.subScore,
      from: o.fromScore,
      to: o.toScore,
      reason: o.reason,
      gate: o.gate,
      at: o.createdAt,
    });
  }
  if (applied.length === 0) return { result, applied, overridden };
  return {
    result: { ...result, dimensions, aggregate: aggregate(dimensions, result.stage, result.overlays, result.killSwitches) },
    applied,
    overridden,
  };
}

function figureViews(inputs: EvaluationInputs, sources: FigureSources, cite: (id: string) => CitationView | null): FigureView[] {
  const out: FigureView[] = [];
  const add = (path: string, label: string, value: number | null, format: FigureView["format"]) => {
    if (value === null) return;
    const source = sources[path];
    out.push({ label, value, format, citation: source ? cite(source) : null });
  };
  add("roundSize", "Round size", inputs.roundSize, "money");
  add("preMoney", "Pre-money ask", inputs.preMoney, "money");
  add("cash", "Cash today", inputs.cash, "money");
  for (let i = 0; i < inputs.plan.revenue.length; i++) {
    add(`plan.revenue.${i}`, `Revenue, Year ${i + 1}`, inputs.plan.revenue[i] ?? null, "thousands");
    add(`plan.grossMargin.${i}`, `Gross margin, Year ${i + 1}`, inputs.plan.grossMargin[i] ?? null, "fraction");
    add(`plan.opex.${i}`, `Operating costs, Year ${i + 1}`, inputs.plan.opex[i] ?? null, "thousands");
  }
  add("arrYear1", "ARR at the end of Year 1", inputs.arrYear1, "thousands");
  add("unit.arpa", "Price per account, monthly", inputs.unit.arpa, "money");
  add("unit.churn", "Monthly churn", inputs.unit.churn, "fraction");
  add("unit.cac", "Blended CAC", inputs.unit.cac, "money");
  add("peerMultiple", "Peer EV/revenue multiple", inputs.peerMultiple, "multiple");
  return out;
}

export type ViewOptions = {
  /** The order is a released Premium report: its review label and memo say it was signed. */
  signed?: boolean;
};

/**
 * The scorecard for one stored evaluation, with reviewer overrides applied on top.
 * Throws when the stored scorecard does not match the expected shape.
 */
export function toEvaluationView(
  evaluation: EvaluationRow,
  overrides: readonly ScoreOverrideRow[],
  options: ViewOptions = {},
): EvaluationView {
  const parsed = storedScorecardSchema.safeParse(evaluation.scorecard);
  if (!parsed.success) throw new Error(`Evaluation ${evaluation.id} has a scorecard this version can't read: ${parsed.error.message}`);
  const stored = parsed.data;
  const { inputs, tier } = stored;

  const claimsById = new Map(evaluation.claims.map((c) => [c.id, c]));
  const cite = (id: string): CitationView | null => {
    const c = claimsById.get(id);
    return c ? { claimId: c.id, fileId: c.fileId, fileName: c.fileName, page: c.page, label: citationLabel(c) } : null;
  };
  const citeAll = (claimIds: readonly string[]) => claimIds.map(cite).filter((c): c is CitationView => c !== null);
  const claimView = (c: CitedClaim): ClaimView => ({ ...c, label: citationLabel(c) });

  const drafted = evaluateRound(inputs, stored.judgement, stored.fundLens);
  const { result, applied, overridden } = applyOverrides(drafted, overrides);
  const a = result.aggregate;

  const memo = composeMemo({
    tier,
    company: inputs.company,
    currency: inputs.currency,
    result,
    claims: evaluation.claims,
    redFlags: evaluation.redFlags,
    claimsToVerify: stored.claimsToVerify,
    questions: evaluation.questions,
    unstable: stored.unstableDimensions,
    inputsOrigin: stored.inputsOrigin,
    overridesApplied: applied.length,
    signed: options.signed,
  });

  const unread = evaluation.claims.filter(isUnreadEntry).map((c) => ({
    id: c.id,
    fileId: c.fileId,
    fileName: c.fileName,
    reason: c.claim.replace(/^Not read: /, ""),
  }));

  const gaps: GapView[] = topGaps(result).map((g) => ({
    key: g.kind === "kill_switch" ? g.id : `${g.dimension}|${g.criterionId}`,
    text: gapLine(g, new Map()),
    severity: g.kind === "kill_switch" && g.result === "fail" ? "fail" : "gap",
    citations: citeAll(g.claimIds),
  }));

  const detail: EvaluationDetail | null =
    tier === "snapshot"
      ? null
      : {
          dimensions: DIMENSION_IDS.map((d) => {
            const r = a.dimensions[d];
            return {
              id: d,
              name: r.name,
              weight: r.weight,
              score: r.score,
              confidence: r.confidence,
              unstable: stored.unstableDimensions.includes(d),
              strengths: result.dimensions[d].strengths,
              subScores: result.dimensions[d].subScores.map((s) => {
                const c = criterion(d, s.id);
                const counted = cappedScore(s);
                return {
                  id: s.id,
                  name: c?.name ?? s.id,
                  anchors: { strong: c?.strong ?? "", adequate: c?.adequate ?? "", weak: c?.weak ?? "" },
                  score: s.score,
                  countedScore: counted.value,
                  capped: counted.capped,
                  overridden: overridden.has(`${d}|${s.id}`),
                  dataStatus: s.dataStatus,
                  dataStatusLabel: DATA_STATUS_LABEL[s.dataStatus],
                  status: s.status,
                  statusLabel: EVIDENCE_STATUS_LABEL[s.status],
                  evidence: s.evidence,
                  citations: citeAll(s.claimIds),
                };
              }),
            };
          }),
          killSwitches: KILL_SWITCH_IDS.map((k) => {
            const s = result.killSwitches[k];
            return {
              id: k,
              label: KILL_SWITCHES[k].label,
              effect: KILL_SWITCHES[k].effect,
              result: s.result,
              resultLabel: KILL_SWITCH_OUTCOME_LABEL[s.result],
              evidence: s.evidence,
              citations: citeAll(s.claimIds),
            };
          }),
          metrics: result.metrics,
          bearCase: result.bearCase,
          fundReturn: result.fundReturn,
          valuation: result.valuation,
          valuationMissing: result.valuationMissing,
          redFlags: evaluation.redFlags.map((f) => ({ text: f.text, citations: citeAll(f.claimIds) })),
          claimsToVerify: stored.claimsToVerify
            .map((c: ClaimToVerify) => ({ claim: claimsById.get(c.claimId), reason: c.reason }))
            .filter((c): c is { claim: CitedClaim; reason: string } => c.claim !== undefined)
            .map((c) => ({ claim: claimView(c.claim), reason: c.reason })),
          questions: evaluation.questions.map((q) => ({
            ...q,
            dimensionName: isDimensionId(q.dimension) ? a.dimensions[q.dimension].name : null,
          })),
          claims: evaluation.claims.filter((c) => !isUnreadEntry(c)).map(claimView),
          figures: figureViews(inputs, stored.figureSources, cite),
          inputsOrigin: stored.inputsOrigin,
          overrides: applied,
        };

  return {
    evaluationId: evaluation.id,
    orderId: evaluation.orderId,
    version: evaluation.version,
    createdAt: evaluation.createdAt,
    model: evaluation.model,
    tier,
    tierLabel: TIER_LABEL[tier],
    reviewLabel: reviewLabel(tier, options.signed),
    company: inputs.company,
    stage: inputs.stage,
    stageLabel: COMPANY_STAGE_LABEL[inputs.stage],
    currency: inputs.currency,
    grade: a.grade,
    recommendation: a.recommendation,
    recommendationLabel: RECOMMENDATION_LABEL[a.recommendation],
    score: a.adjusted,
    weightedScore: a.weighted,
    lowConfidenceCount: a.lowConfidenceCount,
    notes: a.notes,
    topGaps: gaps,
    unread,
    detail,
    memo,
    memoText: memoText(memo),
    disclaimer: EVALUATION_DISCLAIMER,
  };
}
