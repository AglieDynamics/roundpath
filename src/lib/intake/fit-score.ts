/**
 * Fit score for an inbound pitch application against the receiving investor's thesis, out of
 * 100. It runs Matching Engine layers 1, 2, 3 and 6 (layers 4, 5 and 7 learn from outcomes or
 * allocate intros across many investors, which a single inbound application doesn't need):
 *
 * 1. Eligibility gates. A stage the investor never backs (not even next to one they do), or a
 *    cheque band nowhere near the round, fails a gate. A failed gate caps the score at
 *    GATE_CAP so the application ranks low. It is never rejected: every pass is a person's call.
 * 2. Fit features, 100 points: stage 30, sector 30, geography 15, round size 15, cheque 10.
 *    A feature the thesis leaves open scores in full. Rounds in another currency than the
 *    thesis can't be compared without an exchange rate, so they earn half.
 * 3. Evidence confidence, 0 to 1: how much of the application is verified. Deck checked as a PDF
 *    0.35, company domain resolves 0.25 (half when DNS didn't answer), founder email on the
 *    company domain 0.25, optional questions answered 0.15 (in full when the form has none).
 *    The fit is scaled by CONFIDENCE_FLOOR + (1 - CONFIDENCE_FLOOR) x confidence, so an
 *    unverified application keeps at least 60% of its fit.
 * 4. Mutual score (layer 6): the investor's interest (the evidence-weighted fit) multiplied by
 *    the founder's: a lead investor counts in full and one that can't lead 0.92; a cheque that can
 *    cover at least 10% of the round counts in full, a smaller one 0.9, an unknown one 0.96.
 *
 * Pure and deterministic; the breakdown says why each point was given.
 */
import { z } from "zod";
import { money, percent } from "@/lib/format";
import { COMPANY_STAGE_LABEL, COMPANY_STAGES, type CompanyStage } from "@/lib/taxonomy";

export const FIT_VERSION = 1;

export const FEATURES = ["stage", "sector", "geography", "roundSize", "cheque"] as const;
export type Feature = (typeof FEATURES)[number];

export const FEATURE_WEIGHT: Record<Feature, number> = { stage: 30, sector: 30, geography: 15, roundSize: 15, cheque: 10 };
export const FEATURE_LABEL: Record<Feature, string> = {
  stage: "Stage",
  sector: "Sector",
  geography: "Geography",
  roundSize: "Round size",
  cheque: "Cheque size",
};

export const GATES = ["stage", "cheque"] as const;
export type Gate = (typeof GATES)[number];
export const GATE_LABEL: Record<Gate, string> = { stage: "Stage you back", cheque: "Cheque near the round" };
/** Highest score an application that fails an eligibility gate can reach. */
export const GATE_CAP = 30;

export const SIGNALS = ["deck", "domain", "email", "answers"] as const;
export type Signal = (typeof SIGNALS)[number];
export const SIGNAL_WEIGHT: Record<Signal, number> = { deck: 0.35, domain: 0.25, email: 0.25, answers: 0.15 };
export const SIGNAL_LABEL: Record<Signal, string> = {
  deck: "Deck checked as a PDF",
  domain: "Company domain resolves",
  email: "Email on the company domain",
  answers: "Optional questions answered",
};
export const CONFIDENCE_FLOOR = 0.6;

/** Founder-side factors for the mutual score. */
const CANNOT_LEAD_FACTOR = 0.92;
const SMALL_CHEQUE_FACTOR = 0.9;
const UNKNOWN_CHEQUE_FACTOR = 0.96;
/** A cheque that covers at least this share of the round counts as meaningful to the founder. */
const MEANINGFUL_CHEQUE_SHARE = 0.1;

/** Feature points for partial fits. */
const ADJACENT_STAGE_POINTS = 12;
const SECTOR_BASE_POINTS = 20;
const SAME_REGION_POINTS = 8;
const NEAR_ROUND_POINTS = 7;
const OTHER_CURRENCY_SHARE = 0.5;
const STRETCH_CHEQUE_POINTS = 4;
/** A round within half again of the thesis range counts as near it. */
const NEAR_RANGE_FACTOR = 0.5;
/** A cheque fits when it can cover between 5% and 60% of the round (as in Match). */
const CHEQUE_LOW_SHARE = 0.05;
const CHEQUE_HIGH_SHARE = 0.6;
/** The cheque gate fails when the largest cheque is under 2% of the round or the smallest is above it. */
const CHEQUE_GATE_SHARE = 0.02;

export type FitThesis = {
  stages: readonly CompanyStage[];
  sectors: readonly string[];
  countries: readonly string[];
  currency: string;
  roundMin: number | null;
  roundMax: number | null;
  chequeMin: number | null;
  chequeMax: number | null;
  canLead: boolean;
};

export type FitApplication = {
  stage: CompanyStage;
  sectors: readonly string[];
  country: string;
  roundSize: number;
  currency: string;
};

export type FitEvidence = {
  deckVerified: boolean;
  /** Null when DNS didn't answer in time. */
  domainResolves: boolean | null;
  emailOnDomain: boolean;
  optionalQuestions: number;
  optionalAnswered: number;
};

export const fitBreakdownSchema = z.object({
  version: z.literal(FIT_VERSION),
  score: z.number().int().min(0).max(100),
  thesisSet: z.boolean(),
  gates: z.array(z.object({ gate: z.enum(GATES), passed: z.boolean(), reason: z.string() })),
  capped: z.boolean(),
  features: z.array(z.object({ feature: z.enum(FEATURES), points: z.number(), max: z.number(), reason: z.string() })),
  fit: z.number(),
  confidence: z.object({
    value: z.number().min(0).max(1),
    signals: z.array(z.object({ signal: z.enum(SIGNALS), earned: z.number(), weight: z.number() })),
  }),
  evidenceAdjusted: z.number(),
  mutual: z.object({ investor: z.number(), founder: z.number(), reasons: z.array(z.string()) }),
});

export type FitBreakdown = z.infer<typeof fitBreakdownSchema>;

/** Reads a stored breakdown; null for anything this version doesn't recognise. */
export function readFitBreakdown(value: unknown): FitBreakdown | null {
  const parsed = fitBreakdownSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

type Scored = { points: number; reason: string };

const stageIndex = (stage: CompanyStage) => COMPANY_STAGES.indexOf(stage);
const isAdjacent = (stages: readonly CompanyStage[], stage: CompanyStage) =>
  stages.some((s) => Math.abs(stageIndex(s) - stageIndex(stage)) === 1);

function chequeKnown(thesis: FitThesis, app: FitApplication): boolean {
  return (thesis.chequeMin !== null || thesis.chequeMax !== null) && thesis.currency === app.currency;
}

// ---------- layer 1: eligibility gates ----------

export function stageGate(thesis: FitThesis | null, app: FitApplication): { passed: boolean; reason: string } {
  const label = COMPANY_STAGE_LABEL[app.stage];
  if (!thesis || thesis.stages.length === 0) return { passed: true, reason: "Your thesis takes any stage" };
  if (thesis.stages.includes(app.stage) || isAdjacent(thesis.stages, app.stage)) return { passed: true, reason: label };
  return { passed: false, reason: `${label} is not a stage you back` };
}

export function chequeGate(thesis: FitThesis | null, app: FitApplication): { passed: boolean; reason: string } {
  if (!thesis || !chequeKnown(thesis, app)) return { passed: true, reason: "No cheque band to compare" };
  const round = money(app.roundSize, app.currency);
  if (thesis.chequeMin !== null && thesis.chequeMin > app.roundSize) {
    return { passed: false, reason: `Your smallest cheque is larger than the whole ${round} round` };
  }
  if (thesis.chequeMax !== null && thesis.chequeMax < app.roundSize * CHEQUE_GATE_SHARE) {
    return { passed: false, reason: `Your largest cheque is under 2% of the ${round} round` };
  }
  return { passed: true, reason: `Your cheques fit a ${round} round` };
}

// ---------- layer 2: fit features ----------

export function stageFeature(thesis: FitThesis | null, app: FitApplication): Scored {
  const max = FEATURE_WEIGHT.stage;
  const label = COMPANY_STAGE_LABEL[app.stage];
  if (!thesis || thesis.stages.length === 0) return { points: max, reason: "Any stage" };
  if (thesis.stages.includes(app.stage)) return { points: max, reason: label };
  if (isAdjacent(thesis.stages, app.stage)) return { points: ADJACENT_STAGE_POINTS, reason: `${label}, next to your stages` };
  return { points: 0, reason: `${label} is outside your stages` };
}

export function sectorFeature(thesis: FitThesis | null, app: FitApplication): Scored {
  const max = FEATURE_WEIGHT.sector;
  if (!thesis || thesis.sectors.length === 0) return { points: max, reason: "Any sector" };
  const hits = app.sectors.filter((s) => thesis.sectors.includes(s));
  if (hits.length === 0) return { points: 0, reason: "Outside your sectors" };
  const share = hits.length / app.sectors.length;
  return { points: Math.round(SECTOR_BASE_POINTS + (max - SECTOR_BASE_POINTS) * share), reason: hits.join(", ") };
}

export function geographyFeature(
  thesis: FitThesis | null,
  app: FitApplication,
  countryRegion: Readonly<Record<string, string>>,
): Scored {
  const max = FEATURE_WEIGHT.geography;
  if (!thesis || thesis.countries.length === 0) return { points: max, reason: "Anywhere" };
  if (thesis.countries.includes(app.country)) return { points: max, reason: app.country };
  const region = countryRegion[app.country];
  if (region && thesis.countries.some((c) => countryRegion[c] === region)) {
    return { points: SAME_REGION_POINTS, reason: `${app.country}, in ${region} like your countries` };
  }
  return { points: 0, reason: `${app.country} is outside your countries` };
}

export function roundSizeFeature(thesis: FitThesis | null, app: FitApplication): Scored {
  const max = FEATURE_WEIGHT.roundSize;
  if (!thesis || (thesis.roundMin === null && thesis.roundMax === null)) return { points: max, reason: "Any round size" };
  const amount = money(app.roundSize, app.currency);
  if (app.currency !== thesis.currency) {
    return { points: Math.round(max * OTHER_CURRENCY_SHARE), reason: `${amount}; your range is in ${thesis.currency}` };
  }
  const min = thesis.roundMin ?? 0;
  const top = thesis.roundMax ?? Infinity;
  if (app.roundSize >= min && app.roundSize <= top) return { points: max, reason: amount };
  if (app.roundSize >= min * (1 - NEAR_RANGE_FACTOR) && app.roundSize <= top * (1 + NEAR_RANGE_FACTOR)) {
    return { points: NEAR_ROUND_POINTS, reason: `${amount}, close to your range` };
  }
  return { points: 0, reason: `${amount} is outside your range` };
}

export function chequeFeature(thesis: FitThesis | null, app: FitApplication): Scored {
  const max = FEATURE_WEIGHT.cheque;
  if (!thesis || (thesis.chequeMin === null && thesis.chequeMax === null)) return { points: max, reason: "No cheque band set" };
  if (thesis.currency !== app.currency) {
    return { points: Math.round(max * OTHER_CURRENCY_SHARE), reason: `Round in ${app.currency}; your cheques are in ${thesis.currency}` };
  }
  const low = app.roundSize * CHEQUE_LOW_SHARE;
  const high = app.roundSize * CHEQUE_HIGH_SHARE;
  const min = thesis.chequeMin ?? 0;
  const top = thesis.chequeMax ?? Infinity;
  if (top >= low && min <= high) return { points: max, reason: "Your cheque can cover 5% to 60% of the round" };
  if (top >= low / 3 && min <= high * 3) return { points: STRETCH_CHEQUE_POINTS, reason: "Your cheque is a stretch for this round" };
  return { points: 0, reason: min > high ? "Your cheque is too large for this round" : "Your cheque is too small for this round" };
}

// ---------- layer 3: evidence confidence ----------

export function evidenceConfidence(evidence: FitEvidence): FitBreakdown["confidence"] {
  const share: Record<Signal, number> = {
    deck: evidence.deckVerified ? 1 : 0,
    domain: evidence.domainResolves === null ? 0.5 : evidence.domainResolves ? 1 : 0,
    email: evidence.emailOnDomain ? 1 : 0,
    answers: evidence.optionalQuestions === 0 ? 1 : Math.min(1, evidence.optionalAnswered / evidence.optionalQuestions),
  };
  const signals = SIGNALS.map((signal) => ({
    signal,
    weight: SIGNAL_WEIGHT[signal],
    earned: round3(SIGNAL_WEIGHT[signal] * share[signal]),
  }));
  return { value: round3(signals.reduce((sum, s) => sum + s.earned, 0)), signals };
}

// ---------- layer 6: mutual score ----------

export function founderInterest(thesis: FitThesis | null, app: FitApplication): { factor: number; reasons: string[] } {
  if (!thesis) return { factor: UNKNOWN_CHEQUE_FACTOR, reasons: ["No thesis: lead and cheque size unknown"] };
  let factor = 1;
  const reasons: string[] = [];
  if (thesis.canLead) {
    reasons.push("You can lead the round");
  } else {
    factor *= CANNOT_LEAD_FACTOR;
    reasons.push("You don’t lead, so the founder still needs a lead");
  }
  if (!chequeKnown(thesis, app) || thesis.chequeMax === null) {
    factor *= UNKNOWN_CHEQUE_FACTOR;
    reasons.push("Your largest cheque isn’t known in the round’s currency");
  } else if (thesis.chequeMax >= app.roundSize * MEANINGFUL_CHEQUE_SHARE) {
    reasons.push(`Your cheque can cover ${percent(Math.min(1, thesis.chequeMax / app.roundSize), { ratio: true, digits: 0 })} of the round`);
  } else {
    factor *= SMALL_CHEQUE_FACTOR;
    reasons.push("Your largest cheque covers under 10% of the round");
  }
  return { factor: round3(factor), reasons };
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/** The fit score with its full breakdown. A null thesis scores every feature as open. */
export function scoreApplicationFit(
  thesis: FitThesis | null,
  app: FitApplication,
  evidence: FitEvidence,
  countryRegion: Readonly<Record<string, string>>,
): FitBreakdown {
  const gates = [
    { gate: "stage" as const, ...stageGate(thesis, app) },
    { gate: "cheque" as const, ...chequeGate(thesis, app) },
  ];
  const scored: Record<Feature, Scored> = {
    stage: stageFeature(thesis, app),
    sector: sectorFeature(thesis, app),
    geography: geographyFeature(thesis, app, countryRegion),
    roundSize: roundSizeFeature(thesis, app),
    cheque: chequeFeature(thesis, app),
  };
  const features = FEATURES.map((feature) => ({ feature, max: FEATURE_WEIGHT[feature], ...scored[feature] }));
  const fit = features.reduce((sum, f) => sum + f.points, 0);

  const confidence = evidenceConfidence(evidence);
  const evidenceAdjusted = round3(fit * (CONFIDENCE_FLOOR + (1 - CONFIDENCE_FLOOR) * confidence.value));

  const investor = round3(evidenceAdjusted / 100);
  const founder = founderInterest(thesis, app);
  const mutual = Math.round(100 * investor * founder.factor);
  const capped = gates.some((g) => !g.passed) && mutual > GATE_CAP;

  return {
    version: FIT_VERSION,
    score: Math.max(0, Math.min(100, capped ? GATE_CAP : mutual)),
    thesisSet: thesis !== null,
    gates,
    capped,
    features,
    fit,
    confidence,
    evidenceAdjusted,
    mutual: { investor, founder: founder.factor, reasons: founder.reasons },
  };
}
