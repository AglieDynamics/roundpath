/**
 * The Evaluate engine, ported from the original RoundPath.tech Evaluate page. Claude reads
 * the material and judges each sub-criterion with evidence; this module does every
 * calculation: stage and sector weights, caps for missing data, kill-switches, the grade
 * and recommendation, the bear case, the fund-return test and the indicative valuation.
 * It never guesses a market multiple: without a peer multiple and its source there is no
 * valuation. Pure and synchronous, safe for client and server.
 *
 * Units of EvaluationInputs: plan revenue, plan opex and ARR at the end of Year 1 are in
 * thousands of the round currency; gross margin and monthly churn are fractions (0.65,
 * 0.03); round size, pre-money, cash, monthly price per account (ARPA) and CAC are in
 * currency units. Results are in currency units throughout.
 */
import type { EvaluationInputs } from "@/db/schema/evaluation";
import { money, multiple, percent } from "@/lib/format";

// ---------- framework ----------

export const DIMENSION_IDS = ["D1", "D2", "D3", "D4", "D5", "D6", "D7", "D8"] as const;
export type DimensionId = (typeof DIMENSION_IDS)[number];

export type Criterion = { id: string; name: string; strong: string; adequate: string; weak: string };

/** The eight dimensions and their sub-criteria, with the anchors for 5 (strong), 3 and 1 (weak). */
export const DIMENSIONS: Record<DimensionId, { name: string; criteria: readonly Criterion[] }> = {
  D1: {
    name: "Unit economics",
    criteria: [
      { id: "1.1", name: "CAC definition and integrity", strong: "fully loaded, blended and paid split by channel", adequate: "paid only, or blended without breakdown", weak: "undefined, or excludes salaries" },
      { id: "1.2", name: "LTV:CAC on gross margin", strong: "4:1 or better", adequate: "2.5 to 3.5:1", weak: "below 1.5:1" },
      { id: "1.3", name: "CAC payback (SMB / mid-market / enterprise)", strong: "under 9 / 12 / 18 months", adequate: "12-18 / 18-24 / 24-30 months", weak: "over 24 / 30 / 36 months" },
      { id: "1.4", name: "Gross margin vs sector norm", strong: "above norm", adequate: "within 5 points", weak: "more than 10 points below" },
      { id: "1.5", name: "Retention evidence", strong: "cohorts flattening, NRR 110%+ (B2B)", adequate: "logo retention, no cohorts", weak: "no retention data after launch" },
      { id: "1.6", name: "Trajectory", strong: "CAC falling or stable while scaling", adequate: "flat, unclear drivers", weak: "CAC rising faster than price" },
    ],
  },
  D2: {
    name: "Financial model",
    criteria: [
      { id: "2.1", name: "Model integrity", strong: "3-statement, linked, drivers apart from outputs", adequate: "P&L plus cash, partly linked", weak: "top-down revenue line only" },
      { id: "2.2", name: "Growth assumption realism", strong: "bottom-up: pipeline x conversion x capacity", adequate: "top-down with some anchors", weak: "hockey stick with no driver logic" },
      { id: "2.3", name: "Burn multiple", strong: "under 1.0x", adequate: "1.5 to 2.0x", weak: "over 3.0x" },
      { id: "2.4", name: "Runway after round", strong: "24+ months to a named milestone", adequate: "18 months", weak: "under 12 months" },
      { id: "2.5", name: "Sensitivity and scenarios", strong: "base, bear, bull plus tornado on top 5 drivers", adequate: "one downside case", weak: "none" },
      { id: "2.6", name: "Valuation coherence", strong: "DCF and comps within 25% of the ask", adequate: "ask supported by one method", weak: "ask over all methods by 50%+" },
      { id: "2.7", name: "Use of funds", strong: "milestone-mapped with hiring plan and timing", adequate: "category split only", weak: "general corporate purposes" },
    ],
  },
  D3: {
    name: "Market sizing",
    criteria: [
      { id: "3.1", name: "Method", strong: "bottom-up, cross-checked top-down", adequate: "top-down from a credible report", weak: "single \"$X bn industry\" figure" },
      { id: "3.2", name: "Definitional precision", strong: "TAM is spend on this problem", adequate: "somewhat inflated boundary", weak: "whole industry as TAM" },
      { id: "3.3", name: "SAM to SOM logic", strong: "explicit filters and share benchmarks", adequate: "share asserted but plausible (<5%)", weak: "over 10% share with no basis" },
      { id: "3.4", name: "Market growth and timing", strong: "named driver with evidence", adequate: "growth rate, no why-now", weak: "declining or unclear" },
      { id: "3.5", name: "Fund-return test", strong: "passes at base case", adequate: "passes only in bull case", weak: "fails" },
    ],
  },
  D4: {
    name: "Moat and IP",
    criteria: [
      { id: "4.1", name: "Competitive map honesty", strong: "names direct, indirect, incumbent and do-nothing; admits where rivals win", adequate: "partial list", weak: "\"no competitors\" or a rigged 2x2" },
      { id: "4.2", name: "Moat evidence", strong: "measurable: retention lift, data scale, switching cost", adequate: "plausible, emerging", weak: "asserted only" },
      { id: "4.3", name: "IP portfolio", strong: "granted patents, FTO opinion, clean assignments", adequate: "filed or provisional, assignments in place", weak: "none, or IP held by a university or founder" },
      { id: "4.4", name: "Replicability", strong: "incumbent needs 24+ months and $50m+", adequate: "12-24 months", weak: "under 6 months or an API wrapper" },
      { id: "4.5", name: "Durability vs AI and commoditisation", strong: "moat strengthens with model progress", adequate: "neutral", weak: "core value eroded by general AI" },
    ],
  },
  D5: {
    name: "Founders and capital allocation",
    criteria: [
      { id: "5.1", name: "Founder-market fit", strong: "deep specific domain experience, unfair access", adequate: "adjacent experience", weak: "no link to the problem" },
      { id: "5.2", name: "Execution track record", strong: "prior exit or scaled a P&L or team, verifiable", adequate: "senior operator roles", weak: "unverifiable claims" },
      { id: "5.3", name: "Capital efficiency history", strong: "prior rounds hit milestones", adequate: "mixed delivery", weak: "missed milestones, bridge after bridge" },
      { id: "5.4", name: "Team completeness", strong: "key roles filled for the sector", adequate: "one critical gap with a hiring plan", weak: "multiple gaps" },
      { id: "5.5", name: "Alignment and governance", strong: "fair vesting, meaningful founder ownership, real advisors", adequate: "standard but thin", weak: "founders under 10% pre-A, or no vesting" },
      { id: "5.6", name: "Integrity signals", strong: "background clean, claims consistent across sources", adequate: "minor discrepancies", weak: "litigation, sanctions or misrepresentation" },
    ],
  },
  D6: {
    name: "Exit and comparables",
    criteria: [
      { id: "6.1", name: "Buyer universe", strong: "5+ named strategic buyers with acquisition record, plus PE", adequate: "2-4 plausible buyers", weak: "\"a big tech will buy us\"" },
      { id: "6.2", name: "Comps quality", strong: "recent, like-for-like, growth-adjusted", adequate: "dated or mixed models", weak: "cherry-picked outliers" },
      { id: "6.3", name: "Entry valuation vs comps", strong: "discount to growth-adjusted comps", adequate: "in line", weak: "2x premium with no reason" },
      { id: "6.4", name: "Return path", strong: "base case 5x+ early stage after dilution", adequate: "3-5x", weak: "under 2x" },
      { id: "6.5", name: "Exit timing and liquidity", strong: "within fund horizon, window evidenced", adequate: "plausible", weak: "beyond fund life, no secondary path" },
      { id: "6.6", name: "Structural preferences", strong: "clean 1x non-participating", adequate: "some senior preference", weak: "heavy participating stack" },
    ],
  },
  D7: {
    name: "Customer concentration",
    criteria: [
      { id: "7.1", name: "Top-1 customer share", strong: "under 10%", adequate: "15-25%", weak: "over 40%" },
      { id: "7.2", name: "Top-5 share", strong: "under 30%", adequate: "40-55%", weak: "over 70%" },
      { id: "7.3", name: "Contract quality", strong: "multi-year, auto-renew, no termination for convenience", adequate: "annual", weak: "pilots or cancellable at will" },
      { id: "7.4", name: "Dependency concentration", strong: "no channel, supplier or platform over 30%", adequate: "one dependency with mitigation", weak: "single point of failure" },
      { id: "7.5", name: "Diversification trend", strong: "concentration falling", adequate: "flat", weak: "rising" },
    ],
  },
  D8: {
    name: "Regulatory and compliance",
    criteria: [
      { id: "8.1", name: "Regulatory map", strong: "licences, regulators, timelines by jurisdiction", adequate: "primary market mapped", weak: "not addressed" },
      { id: "8.2", name: "Licence and approval status", strong: "held, or filed with credible timeline", adequate: "path identified, counsel engaged", weak: "unlicensed grey zone" },
      { id: "8.3", name: "Data and privacy", strong: "GDPR or local equivalent, DPAs, SOC 2 or ISO 27001", adequate: "in progress", weak: "personal data with no programme" },
      { id: "8.4", name: "Financial crime controls", strong: "KYC/AML, sanctions, MLRO", adequate: "outsourced, documented", weak: "none or sanctioned exposure" },
      { id: "8.5", name: "Product and sector rules", strong: "financial promotion, consumer, AI Act addressed", adequate: "partly", weak: "ignored" },
      { id: "8.6", name: "Structural and tax robustness", strong: "structure reviewed by counsel", adequate: "minor open issues", weak: "offshore with no substance" },
      { id: "8.7", name: "Regulatory change exposure", strong: "survives plausible tightening", adequate: "partly exposed", weak: "one rule change ends the model" },
    ],
  },
};

export type InputStage = EvaluationInputs["stage"];
export const INPUT_STAGES = ["pre_seed", "seed", "series_a", "series_b", "growth"] as const satisfies readonly InputStage[];

type WeightStage = "seed" | "series_a" | "series_b" | "growth";

/** Pre-seed is weighted as seed. */
const WEIGHT_STAGE: Record<InputStage, WeightStage> = {
  pre_seed: "seed",
  seed: "seed",
  series_a: "series_a",
  series_b: "series_b",
  growth: "growth",
};

/** Dimension weights in points out of 100, per stage, before sector rules. */
export const STAGE_WEIGHTS: Record<WeightStage, Record<DimensionId, number>> = {
  seed: { D1: 8, D2: 8, D3: 18, D4: 15, D5: 25, D6: 8, D7: 6, D8: 12 },
  series_a: { D1: 15, D2: 12, D3: 14, D4: 14, D5: 15, D6: 10, D7: 8, D8: 12 },
  series_b: { D1: 18, D2: 15, D3: 10, D4: 13, D5: 10, D6: 12, D7: 10, D8: 12 },
  growth: { D1: 15, D2: 18, D3: 8, D4: 12, D5: 8, D6: 15, D7: 12, D8: 12 },
};

/** Target annual return used by the venture capital method and the DCF. */
export const HURDLE_RATES: Record<WeightStage, number> = { seed: 0.5, series_a: 0.35, series_b: 0.275, growth: 0.2 };

export function hurdleRate(stage: InputStage): number {
  return HURDLE_RATES[WEIGHT_STAGE[stage]];
}

export const OVERLAY_IDS = ["saas", "marketplace", "fintech", "biotech", "hardware", "consumer"] as const;
export type OverlayId = (typeof OVERLAY_IDS)[number];

/** Sector rules: weight shifts in points, and the sector's usual gross margin range. */
export const OVERLAYS: Record<
  OverlayId,
  { label: string; weightShift: Partial<Record<DimensionId, number>>; grossMarginNorm: readonly [number, number] }
> = {
  saas: { label: "SaaS", weightShift: {}, grossMarginNorm: [0.7, 0.8] },
  marketplace: { label: "Marketplace", weightShift: {}, grossMarginNorm: [0.6, 0.75] },
  fintech: { label: "Fintech or digital assets", weightShift: { D8: 8, D3: -4, D6: -4 }, grossMarginNorm: [0.5, 0.7] },
  biotech: { label: "Biotech", weightShift: { D8: 6, D1: -6 }, grossMarginNorm: [0.6, 0.85] },
  hardware: { label: "Hardware", weightShift: {}, grossMarginNorm: [0.3, 0.5] },
  consumer: { label: "Consumer", weightShift: {}, grossMarginNorm: [0.4, 0.6] },
};

export function isOverlayId(value: string): value is OverlayId {
  return (OVERLAY_IDS as readonly string[]).includes(value);
}

export const KILL_SWITCH_IDS = ["K1", "K2", "K3", "K4", "K5", "K6", "K7", "K8", "K9"] as const;
export type KillSwitchId = (typeof KILL_SWITCH_IDS)[number];

/** Kill-switches Claude tests from the material; the engine tests K5, K6 and K8 itself. */
export const READER_KILL_SWITCH_IDS = ["K1", "K2", "K3", "K4", "K7", "K9"] as const satisfies readonly KillSwitchId[];
export type ReaderKillSwitchId = (typeof READER_KILL_SWITCH_IDS)[number];

/** A failed `force_pass` switch forces a Pass; a failed `cap_at_c` switch caps the grade at C. */
export const KILL_SWITCHES: Record<KillSwitchId, { label: string; effect: "force_pass" | "cap_at_c" }> = {
  K1: { label: "Misrepresentation or fabricated metrics", effect: "force_pass" },
  K2: { label: "Licence needed in main market, none held or filed", effect: "cap_at_c" },
  K3: { label: "Sanctions exposure", effect: "force_pass" },
  K4: { label: "Core IP or data not owned or exclusively licensed", effect: "cap_at_c" },
  K5: { label: "Runway under 9 months after the round", effect: "cap_at_c" },
  K6: { label: "Bear-case LTV:CAC under 1.0 (Series A+)", effect: "cap_at_c" },
  K7: { label: "Top customer over 50%, cancellable in 90 days (Series A+)", effect: "cap_at_c" },
  K8: { label: "Fund-return test fails in the bull case", effect: "cap_at_c" },
  K9: { label: "Founder fraud or dishonesty sanction", effect: "force_pass" },
};

/** Qualitative checks, 1 weak to 5 strong. Their mean sets the private-company discount. */
export const QUALITATIVE_CHECKS = ["general", "market", "management", "sales", "purchasing", "product", "financial"] as const;
export type QualitativeCheck = (typeof QUALITATIVE_CHECKS)[number];
export const NEUTRAL_QUALITATIVE_SCORE = 3;

export type Grade = "A" | "B+" | "B" | "C" | "D";

/** Weakest first, so a cap is a minimum over indexes. */
export const RECOMMENDATIONS = ["pass", "conditional", "proceed_to_diligence", "invest"] as const;
export type Recommendation = (typeof RECOMMENDATIONS)[number];

export const RECOMMENDATION_LABEL: Record<Recommendation, string> = {
  pass: "Pass",
  conditional: "Conditional",
  proceed_to_diligence: "Proceed to diligence",
  invest: "Invest",
};

const GRADE_BANDS: readonly { min: number; grade: Grade; recommendation: Recommendation }[] = [
  { min: 85, grade: "A", recommendation: "invest" },
  { min: 75, grade: "B+", recommendation: "proceed_to_diligence" },
  { min: 65, grade: "B", recommendation: "proceed_to_diligence" },
  { min: 55, grade: "C", recommendation: "conditional" },
  { min: 0, grade: "D", recommendation: "pass" },
];

/** Points taken off the weighted score for each dimension judged with low confidence. */
const LOW_CONFIDENCE_PENALTY = 5;
/** Above this share of capped sub-criteria the recommendation is held at Conditional. */
const MAX_CAPPED_SHARE = 0.4;
/** Bear case: revenue this far below plan every year, costs unchanged. */
const BEAR_REVENUE_FACTOR = 0.7;
/** Runway below this many months fails K5 and marks the bear case fragile. */
const MIN_RUNWAY_MONTHS = 9;
/** Customer lifetime is capped at five years. */
const MAX_LIFETIME_MONTHS = 60;
/** Bear-case unit economics: churn 1.5 times higher, CAC 1.25 times higher. */
const BEAR_CHURN_FACTOR = 1.5;
const BEAR_CAC_FACTOR = 1.25;
/** Exit scenarios as a share of the base case Year 5 revenue times the peer multiple. */
const EXIT_SCENARIOS = { bear: 0.6, base: 1, bull: 1.25 } as const;
export type Scenario = keyof typeof EXIT_SCENARIOS;
/** Dilutive rounds between this round and exit. */
const ROUNDS_TO_EXIT = 2;
/** Years from this round to exit. */
const YEARS_TO_EXIT = 5;
/** Two runs of the same dimension further apart than this are unstable. */
export const CONSISTENCY_TOLERANCE = 10;

/** The investor lens used for the fund-return test and the venture capital method. */
export type FundLens = { cheque: number; entryOwnership: number; targetMultiple: number; dilutionPerRound: number };
export const DEFAULT_FUND_LENS: FundLens = { cheque: 500_000, entryOwnership: 0.1, targetMultiple: 10, dilutionPerRound: 0.2 };

// ---------- judgement (what Claude returns, after validation) ----------

/** Whether the material holds the data a sub-criterion needs. */
export type DataStatus = "present" | "absent_expected" | "absent_not_expected" | "inconsistent";
/** Claimed by the founder, derived by calculation, or verified against an outside source. */
export type EvidenceStatus = "claimed" | "derived" | "verified";
export type Confidence = "high" | "medium" | "low";
export type KillSwitchOutcome = "pass" | "fail" | "untested" | "not_applicable";

export type SubScore = {
  /** Criterion id, e.g. "3.5". */
  id: string;
  /** 0 to 5; null only where the engine sets the score (3.5 and 6.4). */
  score: number | null;
  dataStatus: DataStatus;
  status: EvidenceStatus;
  evidence: string;
  /** Claims register entries this score rests on. */
  claimIds: string[];
};

export type DimensionJudgement = { confidence: Confidence; subScores: SubScore[]; strengths: string[] };
export type KillSwitchResult = { result: KillSwitchOutcome; evidence: string; claimIds: string[] };

export type Judgement = {
  dimensions: Record<DimensionId, DimensionJudgement>;
  killSwitches: Partial<Record<ReaderKillSwitchId, KillSwitchResult>>;
};

export const KILL_SWITCH_OUTCOME_LABEL: Record<KillSwitchOutcome, string> = {
  pass: "Pass",
  fail: "Fail",
  untested: "Untested",
  not_applicable: "Not applicable",
};
export const CONFIDENCE_LABEL: Record<Confidence, string> = { high: "High", medium: "Medium", low: "Low" };
export const DATA_STATUS_LABEL: Record<DataStatus, string> = {
  present: "In the material",
  absent_expected: "Missing, expected at this stage",
  absent_not_expected: "Missing, not yet expected",
  inconsistent: "Inconsistent",
};
export const EVIDENCE_STATUS_LABEL: Record<EvidenceStatus, string> = { claimed: "Claimed", derived: "Calculated", verified: "Verified" };

/** Sub-criteria with a missing-data status are capped at this score. */
const DATA_STATUS_CAP: Partial<Record<DataStatus, number>> = { absent_expected: 2, absent_not_expected: 3, inconsistent: 2 };

export function criterion(dimension: DimensionId, criterionId: string): Criterion | undefined {
  return DIMENSIONS[dimension].criteria.find((c) => c.id === criterionId);
}

// ---------- weights and aggregation ----------

function validOverlays(overlays: readonly string[]): OverlayId[] {
  return overlays.filter(isOverlayId);
}

/** Stage weights with sector shifts applied, normalised to sum to 1. */
export function stageWeights(stage: InputStage, overlays: readonly string[]): Record<DimensionId, number> {
  const points = { ...STAGE_WEIGHTS[WEIGHT_STAGE[stage]] };
  for (const overlay of validOverlays(overlays)) {
    for (const [dimension, shift] of Object.entries(OVERLAYS[overlay].weightShift) as [DimensionId, number][]) {
      points[dimension] = Math.max(0, points[dimension] + shift);
    }
  }
  const total = DIMENSION_IDS.reduce((sum, d) => sum + points[d], 0);
  const weights = {} as Record<DimensionId, number>;
  for (const d of DIMENSION_IDS) weights[d] = points[d] / total;
  return weights;
}

/** A sub-score after its missing-data cap; `capped` is true whenever a cap applies. */
export function cappedScore(sub: Pick<SubScore, "score" | "dataStatus">): { value: number; capped: boolean } {
  const value = sub.score ?? 0;
  const cap = DATA_STATUS_CAP[sub.dataStatus];
  return cap === undefined ? { value, capped: false } : { value: Math.min(value, cap), capped: true };
}

/** Diversification counts double at seed; durability against AI counts double for SaaS. */
function criterionMultiplier(dimension: DimensionId, criterionId: string, stage: InputStage, overlays: readonly OverlayId[]): number {
  if (dimension === "D7" && criterionId === "7.5" && WEIGHT_STAGE[stage] === "seed") return 2;
  if (dimension === "D4" && criterionId === "4.5" && overlays.includes("saas")) return 2;
  return 1;
}

/** One dimension's score out of 100: the weighted mean of its capped sub-scores times 20. */
export function scoreDimension(
  dimension: DimensionId,
  judgement: DimensionJudgement | undefined,
  stage: InputStage,
  overlays: readonly string[],
): { score: number; cappedCount: number; criteriaCount: number } {
  const valid = validOverlays(overlays);
  let sum = 0;
  let weight = 0;
  let cappedCount = 0;
  const subScores = judgement?.subScores ?? [];
  for (const sub of subScores) {
    const { value, capped } = cappedScore(sub);
    const m = criterionMultiplier(dimension, sub.id, stage, valid);
    sum += value * m;
    weight += m;
    if (capped) cappedCount++;
  }
  return { score: weight > 0 ? (sum / weight) * 20 : 0, cappedCount, criteriaCount: subScores.length };
}

export type DimensionResult = {
  id: DimensionId;
  name: string;
  weight: number;
  score: number;
  confidence: Confidence;
  cappedCount: number;
};

export type Aggregate = {
  dimensions: Record<DimensionId, DimensionResult>;
  /** Sum of dimension scores times weights, out of 100. */
  weighted: number;
  /** Weighted score less the low-confidence penalty; sets the grade. */
  adjusted: number;
  lowConfidenceCount: number;
  cappedShare: number;
  grade: Grade;
  recommendation: Recommendation;
  /** Why the grade or recommendation was held down, in plain words. */
  notes: string[];
};

function capRecommendation(current: Recommendation, ceiling: Recommendation): Recommendation {
  return RECOMMENDATIONS[Math.min(RECOMMENDATIONS.indexOf(current), RECOMMENDATIONS.indexOf(ceiling))]!;
}

export function aggregate(
  dimensions: Record<DimensionId, DimensionJudgement>,
  stage: InputStage,
  overlays: readonly string[],
  killSwitches: Partial<Record<KillSwitchId, KillSwitchResult>>,
): Aggregate {
  const weights = stageWeights(stage, overlays);
  const results = {} as Record<DimensionId, DimensionResult>;
  let weighted = 0;
  let lowConfidenceCount = 0;
  let cappedTotal = 0;
  let criteriaTotal = 0;
  for (const d of DIMENSION_IDS) {
    const judgement = dimensions[d];
    const { score, cappedCount, criteriaCount } = scoreDimension(d, judgement, stage, overlays);
    const confidence = judgement?.confidence ?? "low";
    results[d] = { id: d, name: DIMENSIONS[d].name, weight: weights[d], score, confidence, cappedCount };
    weighted += score * weights[d];
    if (confidence === "low") lowConfidenceCount++;
    cappedTotal += cappedCount;
    criteriaTotal += criteriaCount;
  }

  const adjusted = Math.max(0, weighted - LOW_CONFIDENCE_PENALTY * lowConfidenceCount);
  const band = GRADE_BANDS.find((b) => adjusted >= b.min)!;
  let grade = band.grade;
  let recommendation = band.recommendation;
  const notes: string[] = [];

  for (const id of KILL_SWITCH_IDS) {
    if (killSwitches[id]?.result !== "fail") continue;
    if (KILL_SWITCHES[id].effect === "force_pass") {
      grade = "D";
      recommendation = "pass";
      notes.push(`${id} failed: forces Pass.`);
    } else if (grade === "A" || grade === "B+" || grade === "B") {
      grade = "C";
      recommendation = capRecommendation(recommendation, "conditional");
      notes.push(`${id} failed: grade capped at C.`);
    }
  }

  const cappedShare = criteriaTotal > 0 ? cappedTotal / criteriaTotal : 0;
  if (cappedShare > MAX_CAPPED_SHARE) {
    recommendation = capRecommendation(recommendation, "conditional");
    notes.push(
      `Insufficient information to grade with confidence: ${percent(cappedShare, { ratio: true, digits: 0 })} of sub-criteria capped for missing data.`,
    );
  }

  return { dimensions: results, weighted, adjusted, lowConfidenceCount, cappedShare, grade, recommendation, notes };
}

// ---------- financials ----------

/** Months of cash, or funded when cash outlasts the plan or the plan turns cash-positive first. */
export type Runway = { funded: true } | { funded: false; months: number };

/** Months until cash runs out, given yearly EBITDA; Infinity when it never does. */
function runwayMonths(cash: number, ebitda: readonly number[]): number {
  let remaining = cash;
  let months = 0;
  for (const e of ebitda) {
    if (e >= 0) return remaining >= 0 ? Infinity : months;
    if (remaining + e < 0) return months + remaining / (-e / 12);
    remaining += e;
    months += 12;
  }
  return remaining < 0 ? months : Infinity;
}

function toRunway(months: number): Runway {
  return Number.isFinite(months) ? { funded: false, months } : { funded: true };
}

function cashTrough(cash: number, ebitda: readonly number[]): number {
  let remaining = cash;
  let lowest = cash;
  for (const e of ebitda) {
    remaining += e;
    lowest = Math.min(lowest, remaining);
  }
  return lowest;
}

/** First plan year (1-based) with non-negative EBITDA, or null. */
function breakevenYear(ebitda: readonly number[]): number | null {
  const i = ebitda.findIndex((e) => e >= 0);
  return i < 0 ? null : i + 1;
}

/** Private-company discount from the qualitative checks: 50% at a mean of 1, down to 30% at 5. */
export function qualitativeDiscount(checks: Record<string, number>): number {
  const scores = QUALITATIVE_CHECKS.map((k) => {
    const v = checks[k];
    return v != null && Number.isFinite(v) && v >= 1 ? Math.min(v, 5) : NEUTRAL_QUALITATIVE_SCORE;
  });
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
  return 0.5 - ((mean - 1) / 4) * 0.2;
}

export type Metrics = {
  /** EBITDA per plan year: revenue times gross margin less opex. */
  ebitda: number[];
  paybackMonths: number | null;
  lifetimeValue: number | null;
  ltvToCac: number | null;
  bearLtvToCac: number | null;
  burnMultiple: number | null;
  /** Null when no plan figures were given. */
  runway: Runway | null;
  cashTrough: number | null;
  /** Base-case return on the fund lens cheque, after dilution. Needs a peer multiple. */
  baseCaseMultiple: number | null;
};

export type BearCase = {
  ebitda: number[];
  runway: Runway;
  cashTrough: number;
  breakevenYearBase: number | null;
  breakevenYearBear: number | null;
  /** Bear-case runway under 9 months. */
  fragile: boolean;
};

export type FundReturnTest = {
  ownershipAtExit: number;
  /** Exit value the company needs for the cheque to return the target multiple. */
  requiredExit: number;
  exits: Record<Scenario, number>;
  passes: Record<Scenario, boolean>;
};

export type Valuation = {
  peerMultiple: number;
  source: string;
  discount: number;
  adjustedMultiple: number;
  hurdleRate: number;
  /** Discounted peer multiple on Year 2 revenue. */
  peerMethod: number;
  /** Exit value discounted at the hurdle rate, diluted by two rounds, less the round. */
  vcMethod: number;
  /** Plan EBITDA and a terminal value at the peer multiple, discounted at the hurdle rate. */
  dcf: number;
  /** Share of the DCF that is terminal value; null when the DCF is zero. */
  terminalValueShare: number | null;
  low: number;
  high: number;
  /** Median of the three methods. */
  mid: number;
  /** (high - low) / mid; null when the midpoint is not positive. */
  spread: number | null;
  /** Pre-money ask against the midpoint; null without an ask or a positive midpoint. */
  askVsMid: number | null;
};

export type Financials = {
  metrics: Metrics;
  bearCase: BearCase | null;
  fundReturn: FundReturnTest | null;
  valuation: Valuation | null;
  /** Why there is no valuation, when there is none. */
  valuationMissing: "no_multiple" | "no_plan" | null;
};

const K = 1000;

function planValues(values: readonly (number | null)[]): number[] {
  return Array.from({ length: 5 }, (_, i) => values[i] ?? 0);
}

/** Every number the engine derives from the founder's figures, before any judgement. */
export function computeFinancials(inputs: EvaluationInputs, fund: FundLens = DEFAULT_FUND_LENS): Financials {
  const revenue = planValues(inputs.plan.revenue);
  const grossMargin = planValues(inputs.plan.grossMargin);
  const opex = planValues(inputs.plan.opex);
  const ebitdaK = revenue.map((r, i) => r * grossMargin[i]! - opex[i]!);
  const startingCashK = ((inputs.cash ?? 0) + (inputs.roundSize ?? 0)) / K;
  const hasPlan = revenue.some((v) => v > 0);
  const { arpa, churn, cac } = inputs.unit;
  const margin1 = grossMargin[0]!;

  const paybackMonths = cac && arpa && margin1 ? cac / (arpa * margin1) : null;
  let lifetimeValue: number | null = null;
  let ltvToCac: number | null = null;
  let bearLtvToCac: number | null = null;
  if (churn && arpa && margin1) {
    lifetimeValue = arpa * margin1 * Math.min(1 / churn, MAX_LIFETIME_MONTHS);
    if (cac) {
      ltvToCac = lifetimeValue / cac;
      const bearLifetimeValue = arpa * margin1 * Math.min(1 / (churn * BEAR_CHURN_FACTOR), MAX_LIFETIME_MONTHS);
      bearLtvToCac = bearLifetimeValue / (cac * BEAR_CAC_FACTOR);
    }
  }
  const burnMultiple = inputs.arrYear1 && ebitdaK[0]! < 0 ? -ebitdaK[0]! / inputs.arrYear1 : null;

  const bearEbitdaK = revenue.map((r, i) => r * BEAR_REVENUE_FACTOR * grossMargin[i]! - opex[i]!);
  const bearRunway = runwayMonths(startingCashK, bearEbitdaK);
  const bearCase: BearCase | null = hasPlan
    ? {
        ebitda: bearEbitdaK.map((e) => e * K),
        runway: toRunway(bearRunway),
        cashTrough: cashTrough(startingCashK, bearEbitdaK) * K,
        breakevenYearBase: breakevenYear(ebitdaK),
        breakevenYearBear: breakevenYear(bearEbitdaK),
        fragile: bearRunway < MIN_RUNWAY_MONTHS,
      }
    : null;

  const peerMultiple = inputs.peerMultiple && inputs.peerMultipleSource?.trim() ? inputs.peerMultiple : null;
  let fundReturn: FundReturnTest | null = null;
  let valuation: Valuation | null = null;
  let baseCaseMultiple: number | null = null;
  if (peerMultiple && hasPlan) {
    const survival = Math.pow(1 - fund.dilutionPerRound, ROUNDS_TO_EXIT);
    const ownershipAtExit = fund.entryOwnership * survival;
    const requiredExit = (fund.cheque / ownershipAtExit) * fund.targetMultiple;
    const year5Revenue = revenue[4]! * K;
    const exits = {
      bear: year5Revenue * EXIT_SCENARIOS.bear * peerMultiple,
      base: year5Revenue * EXIT_SCENARIOS.base * peerMultiple,
      bull: year5Revenue * EXIT_SCENARIOS.bull * peerMultiple,
    };
    fundReturn = {
      ownershipAtExit,
      requiredExit,
      exits,
      passes: { bear: exits.bear >= requiredExit, base: exits.base >= requiredExit, bull: exits.bull >= requiredExit },
    };
    baseCaseMultiple = (exits.base * ownershipAtExit) / fund.cheque;

    const rate = hurdleRate(inputs.stage);
    const discount = qualitativeDiscount(inputs.qualitative);
    const adjustedMultiple = peerMultiple * (1 - discount);
    const peerMethod = revenue[1]! * K * adjustedMultiple;
    const exitValue = year5Revenue * peerMultiple;
    const vcMethod = (exitValue / Math.pow(1 + rate, YEARS_TO_EXIT)) * survival - (inputs.roundSize ?? 0);
    const presentValue = ebitdaK.reduce((sum, e, t) => sum + (e * K) / Math.pow(1 + rate, t + 1), 0);
    const terminalValue = exitValue / Math.pow(1 + rate, YEARS_TO_EXIT);
    const dcf = presentValue + terminalValue;
    const points = [peerMethod, vcMethod, dcf].sort((a, b) => a - b);
    const [low, mid, high] = points as [number, number, number];
    valuation = {
      peerMultiple,
      source: inputs.peerMultipleSource!.trim(),
      discount,
      adjustedMultiple,
      hurdleRate: rate,
      peerMethod,
      vcMethod,
      dcf,
      terminalValueShare: dcf !== 0 ? terminalValue / dcf : null,
      low,
      high,
      mid,
      spread: mid > 0 ? (high - low) / mid : null,
      askVsMid: inputs.preMoney && mid > 0 ? (inputs.preMoney - mid) / mid : null,
    };
  }

  return {
    metrics: {
      ebitda: ebitdaK.map((e) => e * K),
      paybackMonths,
      lifetimeValue,
      ltvToCac,
      bearLtvToCac,
      burnMultiple,
      runway: hasPlan ? toRunway(runwayMonths(startingCashK, ebitdaK)) : null,
      cashTrough: hasPlan ? cashTrough(startingCashK, ebitdaK) * K : null,
      baseCaseMultiple,
    },
    bearCase,
    fundReturn,
    valuation,
    valuationMissing: valuation ? null : !peerMultiple ? "no_multiple" : "no_plan",
  };
}

// ---------- the full evaluation ----------

export type EngineResult = Financials & {
  stage: InputStage;
  overlays: OverlayId[];
  /** The judgement with the engine's own sub-scores (3.5 and 6.4) filled in. */
  dimensions: Record<DimensionId, DimensionJudgement>;
  killSwitches: Record<KillSwitchId, KillSwitchResult>;
  aggregate: Aggregate;
};

function cloneJudgement(dimensions: Record<DimensionId, DimensionJudgement>): Record<DimensionId, DimensionJudgement> {
  const out = {} as Record<DimensionId, DimensionJudgement>;
  for (const d of DIMENSION_IDS) {
    const j = dimensions[d];
    out[d] = {
      confidence: j?.confidence ?? "low",
      strengths: [...(j?.strengths ?? [])],
      subScores: (j?.subScores ?? []).map((s) => ({ ...s, claimIds: [...s.claimIds] })),
    };
  }
  return out;
}

function setDerived(dimensions: Record<DimensionId, DimensionJudgement>, dimension: DimensionId, id: string, score: number, evidence: string) {
  const derived: SubScore = { id, score, dataStatus: "present", status: "derived", evidence, claimIds: [] };
  const subScores = dimensions[dimension].subScores;
  const i = subScores.findIndex((s) => s.id === id);
  if (i < 0) subScores.push(derived);
  else subScores[i] = derived;
}

function markMissing(dimensions: Record<DimensionId, DimensionJudgement>, dimension: DimensionId, id: string, evidence: string) {
  const sub = dimensions[dimension].subScores.find((s) => s.id === id);
  if (sub && sub.score == null) Object.assign(sub, { score: 2, dataStatus: "absent_expected", evidence });
}

/**
 * Runs the engine over the founder's figures and Claude's judgement: fills in the
 * calculated sub-scores and kill-switches, then aggregates the grade.
 */
export function evaluateRound(inputs: EvaluationInputs, judgement: Judgement, fund: FundLens = DEFAULT_FUND_LENS): EngineResult {
  const financials = computeFinancials(inputs, fund);
  const { metrics, fundReturn, valuationMissing } = financials;
  const dimensions = cloneJudgement(judgement.dimensions);
  const currency = inputs.currency;

  if (fundReturn && metrics.baseCaseMultiple != null) {
    const { passes, exits, requiredExit } = fundReturn;
    setDerived(
      dimensions,
      "D3",
      "3.5",
      passes.base ? 5 : passes.bull ? 3 : 1,
      `Calculated: base-case exit ${money(exits.base, currency)} against ${money(requiredExit, currency)} needed.`,
    );
    const moic = metrics.baseCaseMultiple;
    setDerived(dimensions, "D6", "6.4", moic >= 5 ? 5 : moic >= 3 ? 3 : 1, `Calculated: base-case return ${multiple(moic)} after dilution.`);
  } else {
    const reason = valuationMissing === "no_plan" ? "Needs the five-year plan." : "Needs a peer multiple and its source.";
    markMissing(dimensions, "D3", "3.5", reason);
    markMissing(dimensions, "D6", "6.4", reason);
  }

  const killSwitches = {} as Record<KillSwitchId, KillSwitchResult>;
  for (const id of KILL_SWITCH_IDS) killSwitches[id] = { result: "untested", evidence: "Not checked.", claimIds: [] };
  for (const id of READER_KILL_SWITCH_IDS) {
    const tested = judgement.killSwitches[id];
    if (tested) killSwitches[id] = { ...tested, claimIds: [...tested.claimIds] };
  }

  killSwitches.K5 = !metrics.runway
    ? { result: "untested", evidence: "No plan figures given.", claimIds: [] }
    : metrics.runway.funded
      ? { result: "pass", evidence: "Calculated: cash never runs out on the base plan.", claimIds: [] }
      : {
          result: metrics.runway.months < MIN_RUNWAY_MONTHS ? "fail" : "pass",
          evidence: `Calculated: base-case runway of ${metrics.runway.months.toFixed(1)} months.`,
          claimIds: [],
        };

  killSwitches.K8 = fundReturn
    ? {
        result: fundReturn.passes.bull ? "pass" : "fail",
        evidence: `Calculated: bull-case exit ${money(fundReturn.exits.bull, currency)} against ${money(fundReturn.requiredExit, currency)} needed.`,
        claimIds: [],
      }
    : {
        result: "untested",
        evidence: valuationMissing === "no_plan" ? "Needs the five-year plan." : "Needs a peer multiple and its source.",
        claimIds: [],
      };

  killSwitches.K6 =
    WEIGHT_STAGE[inputs.stage] === "seed"
      ? { result: "not_applicable", evidence: "Applies from Series A.", claimIds: [] }
      : metrics.bearLtvToCac == null
        ? { result: "untested", evidence: "Churn or CAC not given.", claimIds: [] }
        : {
            result: metrics.bearLtvToCac < 1 ? "fail" : "pass",
            evidence: `Calculated: bear-case LTV:CAC of ${metrics.bearLtvToCac.toFixed(2)}.`,
            claimIds: [],
          };

  return {
    ...financials,
    stage: inputs.stage,
    overlays: validOverlays(inputs.overlays),
    dimensions,
    killSwitches,
    aggregate: aggregate(dimensions, inputs.stage, inputs.overlays, killSwitches),
  };
}

// ---------- consistency run ----------

/**
 * Pro and Premium score every dimension twice. A dimension whose two scores differ by more
 * than 10 points is unstable: its sub-scores are averaged and its confidence set to low.
 * Kill-switches come from the first run.
 */
export function reconcileRuns(
  first: Judgement,
  second: Judgement,
  stage: InputStage,
  overlays: readonly string[],
): { judgement: Judgement; unstable: DimensionId[] } {
  const dimensions = cloneJudgement(first.dimensions);
  const unstable: DimensionId[] = [];
  for (const d of DIMENSION_IDS) {
    const a = scoreDimension(d, first.dimensions[d], stage, overlays).score;
    const b = scoreDimension(d, second.dimensions[d], stage, overlays).score;
    if (Math.abs(a - b) <= CONSISTENCY_TOLERANCE) continue;
    unstable.push(d);
    const other = new Map((second.dimensions[d]?.subScores ?? []).map((s) => [s.id, s.score]));
    dimensions[d] = {
      ...dimensions[d],
      confidence: "low",
      subScores: dimensions[d].subScores.map((s) =>
        s.score == null ? s : { ...s, score: Math.round((s.score + (other.get(s.id) ?? 0)) / 2) },
      ),
    };
  }
  return { judgement: { dimensions, killSwitches: first.killSwitches }, unstable };
}

// ---------- gaps ----------

export type Gap =
  | {
      kind: "criterion";
      dimension: DimensionId;
      criterionId: string;
      criterionName: string;
      dataStatus: DataStatus;
      score: number | null;
      evidence: string;
      claimIds: string[];
      /** Points of the adjusted score this sub-criterion costs against a 5. */
      impact: number;
    }
  | {
      kind: "kill_switch";
      id: KillSwitchId;
      label: string;
      result: "fail" | "untested";
      evidence: string;
      claimIds: string[];
    };

/** Every sub-criterion with missing data or a score of 2 or less, then failed or untested kill-switches. */
export function listGaps(result: EngineResult): Gap[] {
  const gaps: Gap[] = [];
  const weights = result.aggregate.dimensions;
  for (const d of DIMENSION_IDS) {
    const subScores = result.dimensions[d].subScores;
    const totalMultiplier = subScores.reduce((n, s) => n + criterionMultiplier(d, s.id, result.stage, result.overlays), 0);
    for (const sub of subScores) {
      if (sub.dataStatus === "present" && (sub.score ?? 0) > 2) continue;
      const m = criterionMultiplier(d, sub.id, result.stage, result.overlays);
      const shortfall = 5 - cappedScore(sub).value;
      gaps.push({
        kind: "criterion",
        dimension: d,
        criterionId: sub.id,
        criterionName: criterion(d, sub.id)?.name ?? sub.id,
        dataStatus: sub.dataStatus,
        score: sub.score,
        evidence: sub.evidence,
        claimIds: sub.claimIds,
        impact: totalMultiplier > 0 ? (weights[d].weight * shortfall * 20 * m) / totalMultiplier : 0,
      });
    }
  }
  for (const id of KILL_SWITCH_IDS) {
    const k = result.killSwitches[id];
    if (k.result !== "fail" && k.result !== "untested") continue;
    gaps.push({ kind: "kill_switch", id, label: KILL_SWITCHES[id].label, result: k.result, evidence: k.evidence, claimIds: k.claimIds });
  }
  return gaps;
}

/**
 * The gaps that matter most: failed kill-switches first (they cap the grade), then the
 * sub-criteria that cost the most points, then untested kill-switches.
 */
export function topGaps(result: EngineResult, count = 3): Gap[] {
  const rank = (g: Gap) => (g.kind === "kill_switch" ? (g.result === "fail" ? 0 : 2) : 1);
  return listGaps(result)
    .map((gap, order) => ({ gap, order }))
    .sort((a, b) => {
      const byRank = rank(a.gap) - rank(b.gap);
      if (byRank !== 0) return byRank;
      if (a.gap.kind === "criterion" && b.gap.kind === "criterion" && a.gap.impact !== b.gap.impact) {
        return b.gap.impact - a.gap.impact;
      }
      return a.order - b.order;
    })
    .slice(0, count)
    .map(({ gap }) => gap);
}
