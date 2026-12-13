/**
 * Schemas for Claude's structured answers and their conversion into engine types. Model
 * output is untrusted: every answer is parsed with these schemas, claim ids are kept only
 * when they exist in the claims register, and every figure must point at a claim. The
 * schemas double as the JSON schema sent to the API; constraints the API can't enforce
 * (bounds, lengths) are enforced here. Pure: safe for tests.
 */
import { z } from "zod";
import type { CitedClaim, EvaluationInputs } from "@/db/schema/evaluation";
import { CURRENCIES, type Currency } from "@/lib/taxonomy";
import {
  DIMENSION_IDS,
  DIMENSIONS,
  OVERLAY_IDS,
  READER_KILL_SWITCH_IDS,
  type DimensionId,
  type DimensionJudgement,
  type Judgement,
  type KillSwitchResult,
  type OverlayId,
  type ReaderKillSwitchId,
  type SubScore,
} from "./engine";
import { MAX_PEER_MULTIPLE, PLAN_YEARS } from "./inputs";

/** Long enough for any honest answer; anything longer is a malfunction, not prose. */
const TEXT_MAX = 4000;

const claimIdList = z.array(z.string().max(16)).describe("Ids from the claims register that this rests on, e.g. [\"C4\", \"C12\"].");

// ---------- scoring ----------

const subScoreOutput = z.object({
  id: z.string().max(8).describe("Sub-criterion id from the rubric, e.g. \"1.3\"."),
  score: z.int().min(0).max(5).nullable().describe("0 to 5 against the anchors. Null only for 3.5 and 6.4, which the engine sets."),
  dataStatus: z.enum(["present", "absent_expected", "absent_not_expected", "inconsistent"]),
  status: z.enum(["claimed", "derived", "verified"]),
  evidence: z.string().max(TEXT_MAX).describe("One short sentence: why this score. No page or slide numbers."),
  claimIds: claimIdList,
});

const dimensionOutput = z.object({
  id: z.enum(DIMENSION_IDS),
  confidence: z.enum(["high", "medium", "low"]),
  subScores: z.array(subScoreOutput).describe("One entry per sub-criterion of this dimension in the rubric."),
  strengths: z.array(z.string().max(TEXT_MAX)).describe("Up to four strengths, each one sentence."),
});

const priority = z.enum(["P1", "P2", "P3"]);

export const scoringOutputSchema = z.object({
  dimensions: z.array(dimensionOutput).describe("All eight dimensions, D1 to D8."),
  killSwitches: z
    .array(
      z.object({
        id: z.enum(READER_KILL_SWITCH_IDS),
        result: z.enum(["pass", "fail", "untested", "not_applicable"]),
        evidence: z.string().max(TEXT_MAX),
        claimIds: claimIdList,
      }),
    )
    .describe("K1, K2, K3, K4, K7 and K9."),
  redFlags: z.array(z.object({ text: z.string().max(TEXT_MAX), claimIds: claimIdList })),
  claimsToVerify: z.array(z.object({ claimId: z.string().max(16), reason: z.string().max(TEXT_MAX) })),
  questions: z
    .array(z.object({ priority, dimension: z.enum(DIMENSION_IDS), question: z.string().max(TEXT_MAX) }))
    .describe("At most eight, most important first."),
});
export type ScoringOutput = z.infer<typeof scoringOutputSchema>;

export type RedFlag = { text: string; claimIds: string[] };
export type ClaimToVerify = { claimId: string; reason: string };
/** Matches the evaluations.questions column; `dimension` is D1 to D8. */
export type DiligenceQuestion = { priority: z.infer<typeof priority>; dimension: string; question: string };

export type ScoringResult = {
  judgement: Judgement;
  redFlags: RedFlag[];
  claimsToVerify: ClaimToVerify[];
  questions: DiligenceQuestion[];
};

/** Criteria the engine scores from the fund-return test; Claude's score for them is ignored. */
export const ENGINE_SET_CRITERIA: ReadonlySet<string> = new Set(["3.5", "6.4"]);
const MAX_STRENGTHS = 4;
const MAX_QUESTIONS = 8;

function knownIds(ids: readonly string[], known: ReadonlySet<string>): string[] {
  return [...new Set(ids.filter((id) => known.has(id)))];
}

function normaliseDimension(
  dimension: DimensionId,
  output: ScoringOutput["dimensions"][number] | undefined,
  known: ReadonlySet<string>,
): DimensionJudgement {
  const returned = new Map<string, ScoringOutput["dimensions"][number]["subScores"][number]>();
  for (const sub of output?.subScores ?? []) if (!returned.has(sub.id)) returned.set(sub.id, sub);

  const subScores = DIMENSIONS[dimension].criteria.map((c): SubScore => {
    const sub = returned.get(c.id);
    if (!sub) {
      return { id: c.id, score: 0, dataStatus: "absent_expected", status: "claimed", evidence: "No score returned.", claimIds: [] };
    }
    return {
      id: c.id,
      score: ENGINE_SET_CRITERIA.has(c.id) ? null : sub.score,
      dataStatus: sub.dataStatus,
      status: sub.status,
      evidence: sub.evidence.trim(),
      claimIds: knownIds(sub.claimIds, known),
    };
  });

  return {
    confidence: output?.confidence ?? "low",
    strengths: (output?.strengths ?? []).map((s) => s.trim()).filter(Boolean).slice(0, MAX_STRENGTHS),
    subScores,
  };
}

/**
 * Maps a validated scoring answer onto the rubric: every criterion present once (missing
 * ones scored 0 as absent), unknown criteria and claim ids dropped, engine-set criteria
 * left for the engine.
 */
export function toScoringResult(output: ScoringOutput, claims: readonly CitedClaim[]): ScoringResult {
  const known = new Set(claims.map((c) => c.id));
  const byDimension = new Map<DimensionId, ScoringOutput["dimensions"][number]>();
  for (const d of output.dimensions) if (!byDimension.has(d.id)) byDimension.set(d.id, d);

  const dimensions = {} as Record<DimensionId, DimensionJudgement>;
  for (const d of DIMENSION_IDS) dimensions[d] = normaliseDimension(d, byDimension.get(d), known);

  const killSwitches: Partial<Record<ReaderKillSwitchId, KillSwitchResult>> = {};
  for (const k of output.killSwitches) {
    killSwitches[k.id] ??= { result: k.result, evidence: k.evidence.trim(), claimIds: knownIds(k.claimIds, known) };
  }

  return {
    judgement: { dimensions, killSwitches },
    redFlags: output.redFlags
      .map((f) => ({ text: f.text.trim(), claimIds: knownIds(f.claimIds, known) }))
      .filter((f) => f.text !== ""),
    claimsToVerify: output.claimsToVerify
      .filter((c) => known.has(c.claimId))
      .map((c) => ({ claimId: c.claimId, reason: c.reason.trim() })),
    questions: output.questions
      .map((q) => ({ ...q, question: q.question.trim() }))
      .filter((q) => q.question !== "")
      .slice(0, MAX_QUESTIONS),
  };
}

// ---------- intake: figures read from the material ----------

const figure = z.object({
  value: z.number().nullable().describe("The figure as stated, converted to the unit asked for; null if the register does not state it."),
  claimId: z.string().max(16).nullable().describe("The claim the figure was copied from; null when value is null."),
});
const planYears = z.array(figure).describe("Year 1 to Year 5 of the plan, five entries.");

export const intakeOutputSchema = z.object({
  currency: z.enum(CURRENCIES).nullable(),
  overlays: z.array(z.enum(OVERLAY_IDS)).describe("Sector rules that apply to this company."),
  roundSize: figure,
  preMoney: figure,
  cash: figure,
  revenue: planYears,
  grossMargin: planYears,
  opex: planYears,
  arrYear1: figure,
  arpa: figure,
  churn: figure,
  cac: figure,
  peerMultiple: figure,
  peerMultipleSource: z.string().max(TEXT_MAX).nullable().describe("Who published the multiple and when, as the material names it; null if not named."),
});
export type IntakeOutput = z.infer<typeof intakeOutputSchema>;

/** The engine figures intake can fill; the rest of EvaluationInputs comes from the order or the founder. */
export type ExtractedFigures = Pick<
  EvaluationInputs,
  "roundSize" | "preMoney" | "cash" | "plan" | "arrYear1" | "unit" | "peerMultiple" | "peerMultipleSource"
> & { currency: Currency | null; overlays: OverlayId[] };

/** Field path (e.g. "plan.revenue.0", "unit.cac") to the claim each figure came from. */
export type FigureSources = Record<string, string>;


/**
 * Keeps only figures that point at a real claim, converts percentages written as whole
 * numbers into fractions, and drops impossible values (negative cash, revenue or costs).
 */
export function toExtractedFigures(output: IntakeOutput, claims: readonly CitedClaim[]): { figures: ExtractedFigures; sources: FigureSources } {
  const known = new Set(claims.map((c) => c.id));
  const sources: FigureSources = {};

  const take = (path: string, f: z.infer<typeof figure> | undefined, rule: "non_negative" | "fraction" | "positive" | "multiple"): number | null => {
    if (!f || f.value == null || !Number.isFinite(f.value) || !f.claimId || !known.has(f.claimId)) return null;
    let value = f.value;
    if (rule === "fraction" && value > 1 && value <= 100) value /= 100;
    if (rule === "fraction" && (value < 0 || value > 1)) return null;
    if (rule === "non_negative" && value < 0) return null;
    if (rule === "positive" && value <= 0) return null;
    if (rule === "multiple" && (value <= 0 || value > MAX_PEER_MULTIPLE)) return null;
    sources[path] = f.claimId;
    return value;
  };
  const years = (key: "revenue" | "grossMargin" | "opex", rule: "non_negative" | "fraction") =>
    Array.from({ length: PLAN_YEARS }, (_, i) => take(`plan.${key}.${i}`, output[key][i], rule));

  const peerMultiple = take("peerMultiple", output.peerMultiple, "multiple");
  const source = output.peerMultipleSource?.trim() || null;
  if (peerMultiple === null || source === null) delete sources.peerMultiple;

  return {
    figures: {
      currency: output.currency,
      overlays: [...new Set(output.overlays)],
      roundSize: take("roundSize", output.roundSize, "positive"),
      preMoney: take("preMoney", output.preMoney, "positive"),
      cash: take("cash", output.cash, "non_negative"),
      plan: { revenue: years("revenue", "non_negative"), grossMargin: years("grossMargin", "fraction"), opex: years("opex", "non_negative") },
      arrYear1: take("arrYear1", output.arrYear1, "non_negative"),
      unit: {
        arpa: take("unit.arpa", output.arpa, "positive"),
        churn: take("unit.churn", output.churn, "fraction"),
        cac: take("unit.cac", output.cac, "positive"),
      },
      // A multiple without a named source is never used: the engine does not guess multiples.
      peerMultiple: peerMultiple !== null && source !== null ? peerMultiple : null,
      peerMultipleSource: peerMultiple !== null ? source : null,
    },
    sources,
  };
}
