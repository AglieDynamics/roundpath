/**
 * Match scoring, ported from the original RoundPath.tech site and extended with the Matching
 * Engine's learning layers. Pure and safe for client and server.
 *
 * Fit on paper (layers 1 to 3) adds six components to at most 100: stage 25, sector 25,
 * geography 15, cheque size 15, recency 10 and keywords 10. Missing data earns a small
 * neutral score, so a sparse profile is neither rewarded nor buried.
 *
 * Evidence (layers 4 and 5) adjusts the fit with what investors did on RoundPath:
 * - Response, -10 to +10: the investor's reply rate, smoothed towards the base reply rate.
 * - Intent, 0 to +10: meetings and investments in the last year, weighted towards the last
 *   six months and towards the founder's stage and sectors.
 * Each is zero until its evidence passes the threshold in lib/outcomes/model (at least 5
 * outcomes from at least 3 independent parties: different people on paid founder plans), so an
 * investor without it is neither rewarded nor punished. The evidence is what the scheduled
 * outcomes rollup last published, and results show it as labels and points, never as counts.
 * The score is the sum, kept between 0 and 100.
 */
import { integer, money } from "@/lib/format";
import {
  betaPrior,
  evidenceConfidence,
  meetsEvidenceThreshold,
  posteriorMean,
  type IntentEvidence,
  type OutcomeEvidence,
  type ResponseEvidence,
} from "@/lib/outcomes/model";
import { DIRECTORY_STAGE_LABEL, type Sector } from "@/lib/taxonomy";

/** Stages a founder can raise at in Match, in order. */
export const MATCH_STAGES = ["pre_seed", "seed", "series_a", "series_b", "series_c_plus"] as const;
export type MatchStage = (typeof MATCH_STAGES)[number];

/** Directory stage code each Match stage looks for first. */
export const MATCH_STAGE_CODE: Record<MatchStage, string> = {
  pre_seed: "P",
  seed: "S",
  series_a: "A",
  series_b: "B",
  series_c_plus: "C",
};

export const INVESTOR_TYPE_FILTERS = ["all", "funds", "accelerators", "angels"] as const;
export type InvestorTypeFilter = (typeof INVESTOR_TYPE_FILTERS)[number];

export const INVESTOR_TYPE_FILTER_LABEL: Record<InvestorTypeFilter, string> = {
  all: "All types",
  funds: "Funds and firms",
  accelerators: "Accelerators",
  angels: "Angel networks",
};

export type Geography = { kind: "region" | "country"; value: string };

export type MatchInput = {
  stage: MatchStage;
  /** Up to three sectors from the taxonomy. */
  sectors: Sector[];
  geography: Geography | null;
  roundSizeUsd: number | null;
  /** Lower-case phrases, each at least two characters. */
  keywords: string[];
  investorType: InvestorTypeFilter;
  /** Leave out investors with no stage, sector or generalist data. */
  onlyWithData: boolean;
};

/** The fields scoring reads from a directory investor. */
export type ScoringInvestor = {
  id: string;
  name: string;
  type: string;
  country: string | null;
  region: string | null;
  /** Directory stage codes, e.g. "PSA". */
  stageCodes: string | null;
  sectors: string[];
  generalist: boolean;
  investmentGeography: string | null;
  chequeMinUsd: number | null;
  chequeMaxUsd: number | null;
  fundSizeText: string | null;
  fundSizeUsdM: number | null;
  fundYear: number | null;
  /** True when the source says the firm is investing now, false when it is not taking deals. */
  investingNow: boolean | null;
  description: string | null;
  sectorFocusText: string | null;
  sourceListCount: number;
  investmentCount: number | null;
};

/** Fit on paper: what the directory says about the investor. */
export const FIT_COMPONENTS = ["stage", "sector", "geography", "cheque", "recency", "keywords"] as const;
/** Evidence: what investors did on RoundPath (Matching Engine layers 4 and 5). */
export const EVIDENCE_COMPONENTS = ["response", "intent"] as const;
export const SCORE_COMPONENTS = [...FIT_COMPONENTS, ...EVIDENCE_COMPONENTS] as const;
export type EvidenceComponent = (typeof EVIDENCE_COMPONENTS)[number];
export type ScoreComponent = (typeof SCORE_COMPONENTS)[number];

const evidenceComponents: ReadonlySet<ScoreComponent> = new Set(EVIDENCE_COMPONENTS);

export function isEvidenceComponent(component: ScoreComponent): component is EvidenceComponent {
  return evidenceComponents.has(component);
}

/** Most points each component adds. The fit components add up to 100. */
export const COMPONENT_MAX: Record<ScoreComponent, number> = {
  stage: 25,
  sector: 25,
  geography: 15,
  cheque: 15,
  recency: 10,
  keywords: 10,
  response: 10,
  intent: 10,
};

/** Fewest points: zero, except response, which takes up to 10 off investors who rarely reply. */
export const COMPONENT_MIN: Record<ScoreComponent, number> = {
  stage: 0,
  sector: 0,
  geography: 0,
  cheque: 0,
  recency: 0,
  keywords: 0,
  response: -10,
  intent: 0,
};

export const COMPONENT_LABEL: Record<ScoreComponent, string> = {
  stage: "Stage",
  sector: "Sector",
  geography: "Geography",
  cheque: "Cheque size",
  recency: "Recency",
  keywords: "Keywords",
  response: "Response",
  intent: "Intent",
};

/** Layer 4 prior: the base reply rate, counted as this many contacts. */
const RESPONSE_PRIOR_CONTACTS = 8;
/** Response pills show once the layer moves the score by at least this much either way. */
const RESPONSE_PILL_POINTS = 2;
/** A smoothed reply rate at or above this reads as "Usually replies". */
const USUALLY_REPLIES_RATE = 0.5;
/** Layer 5: weighted activity at which intent reaches half its weight. */
const INTENT_HALF_ACTIVITY = 5;
/** Activity older than six months counts this much of an event. */
const OLDER_ACTIVITY_WEIGHT = 0.5;

/** Scores of 70 or more are counted as strong matches. */
export const STRONG_MATCH_SCORE = 70;

export type ScorePart = {
  component: ScoreComponent;
  points: number;
  /** Why the points were given, in sentence case; empty when there is nothing to say. */
  reason: string;
  /** The investor's record lacks the data this component needs (for evidence: none published yet). */
  missingData: boolean;
};

export type ScoredInvestor<T extends ScoringInvestor = ScoringInvestor> = {
  investor: T;
  /** The sum of the parts, kept between 0 and 100. */
  score: number;
  /** The sum before it is kept to 0–100, so evidence still separates two perfect fits. */
  total: number;
  parts: ScorePart[];
};

export type ScoringContext = {
  /** Country to region, learned from the directory, for "same region" geography fits. */
  countryRegion: Readonly<Record<string, string>>;
  /** Fund vintages are judged against this year. */
  currentYear: number;
  /** Published outcome evidence for layers 4 and 5. */
  evidence: OutcomeEvidence;
};

type Fit = Omit<ScorePart, "component">;

const fit = (points: number, reason = "", missingData = false): Fit => ({ points, reason, missingData });

/** Stage order used to find adjacent stages; D (Series D+) sits after C. */
const STAGE_ORDER = "PSABCD";

export function stageFit(stage: MatchStage, investor: ScoringInvestor): Fit {
  const codes = investor.stageCodes ?? "";
  if (!codes) return fit(8, "Stage not listed", true);
  const code = MATCH_STAGE_CODE[stage];
  if (codes.includes(code) || (code === "C" && /[CD]/.test(codes))) return fit(25, DIRECTORY_STAGE_LABEL[code]);
  if (codes.includes("E") && "PSA".includes(code)) return fit(20, "Early stage");
  if (/[LG]/.test(codes) && "BC".includes(code)) return fit(18, "Later stage");
  const at = STAGE_ORDER.indexOf(code);
  const adjacent = [...codes].some((c) => STAGE_ORDER.includes(c) && Math.abs(STAGE_ORDER.indexOf(c) - at) === 1);
  return adjacent ? fit(10, "Adjacent stage") : fit(0, "Different stage");
}

export function sectorFit(sectors: readonly string[], investor: ScoringInvestor): Fit {
  if (sectors.length === 0) return fit(15);
  const hits = sectors.filter((s) => investor.sectors.includes(s));
  if (hits.length >= Math.min(2, sectors.length)) return fit(25, hits.join(" + "));
  if (hits.length > 0) return fit(18, hits[0]);
  if (investor.generalist) return fit(15, "Generalist");
  if (investor.sectors.length === 0) return fit(6, "Sector not listed", true);
  return fit(0, "Other sectors");
}

export function geographyFit(
  geography: Geography | null,
  investor: ScoringInvestor,
  countryRegion: ScoringContext["countryRegion"],
): Fit {
  if (!geography) return fit(15);
  const investsIn = (investor.investmentGeography ?? "").toLowerCase();
  const place = geography.value;
  if (geography.kind === "country") {
    if (investor.country === place) return fit(15, `Based in ${place}`);
    if (investsIn.includes(place.toLowerCase())) return fit(15, `Invests in ${place}`);
    if (investor.region && investor.region === countryRegion[place]) return fit(11, investor.region);
  } else {
    if (investor.region === place) return fit(15, place);
    // Matches on the region's first word ("europe", "latin", "north"), as the original site did.
    const firstWord = place.toLowerCase().split(" ")[0] ?? "";
    if (firstWord && investsIn.includes(firstWord)) return fit(12, `Invests in ${place}`);
  }
  if (/global|worldwide/.test(investsIn)) return fit(9, "Global");
  if (!investor.region && !investsIn) return fit(4, "Location not listed", true);
  return fit(0, "Other geography");
}

function chequeRange(min: number, max: number): string {
  return min === max ? money(min, "USD") : `${money(min, "USD")}–${money(max, "USD")}`;
}

/**
 * A cheque fits when it can cover between 5% and 60% of the round. Without a stated cheque,
 * fund size stands in: funds typically write cheques of 0.5% to 5% of the fund.
 */
export function chequeFit(roundSizeUsd: number | null, investor: ScoringInvestor): Fit {
  if (!roundSizeUsd) return fit(8);
  const low = roundSizeUsd * 0.05;
  const high = roundSizeUsd * 0.6;
  if (investor.chequeMinUsd) {
    const min = investor.chequeMinUsd;
    const max = investor.chequeMaxUsd || min;
    if (max >= low && min <= high) return fit(15, `Cheque ${chequeRange(min, max)}`);
    if (max >= low / 3 && min <= high * 3) return fit(7, "Cheque a stretch");
    return fit(0, min > high ? "Cheque too large" : "Cheque too small");
  }
  if (investor.fundSizeUsdM) {
    const fundUsd = investor.fundSizeUsdM * 1e6;
    const label = `${investor.fundSizeText ?? money(fundUsd, "USD")} fund`;
    return fundUsd * 0.05 >= low && fundUsd * 0.005 <= high ? fit(11, label) : fit(3, label);
  }
  return fit(5, "", true);
}

/** Recent vintages: within 4 years scores full, within 7 years partly. */
export function recencyFit(investor: ScoringInvestor, currentYear: number): Fit {
  if (investor.investingNow === true) return fit(10, "Investing now");
  if (investor.investingNow === false) return fit(0, "Not taking deals");
  const year = investor.fundYear;
  if (!year) return fit(4, "", true);
  if (year >= currentYear - 4) return fit(10, `${year} fund`);
  if (year >= currentYear - 7) return fit(6, `${year} fund`);
  return fit(3, `${year} fund`);
}

export function keywordFit(keywords: readonly string[], investor: ScoringInvestor): Fit {
  if (keywords.length === 0) return fit(0);
  const text = `${investor.name} ${investor.description ?? ""} ${investor.sectorFocusText ?? ""}`.toLowerCase();
  const hits = keywords.filter((k) => text.includes(k));
  return fit(Math.min(10, hits.length * 5), hits.map((k) => `“${k}”`).join(", "));
}

const noEvidence = (): Fit => fit(0, "", true);

/**
 * Layer 4, response. The investor's reply rate is smoothed with a Beta prior centred on the
 * base reply rate μ and worth RESPONSE_PRIOR_CONTACTS (κ) contacts:
 *   rate = (replies + κμ) / (contacts + κ)
 * The lift is how far the smoothed rate sits from μ, as a share of the room on that side,
 *   lift = (rate − μ) / (1 − μ) above μ, (rate − μ) / μ below,
 * which equals confidence × (observed lift), with confidence = contacts / (contacts + κ). So
 * five contacts move the score by at most 4 points and forty by up to 8.
 * Points = round(10 × lift).
 */
export function responseFit(evidence: ResponseEvidence | null, baseRate: number): Fit {
  if (!evidence || !meetsEvidenceThreshold({ outcomes: evidence.contacts, parties: evidence.parties })) return noEvidence();
  const rate = posteriorMean(betaPrior(baseRate, RESPONSE_PRIOR_CONTACTS), evidence.replies, evidence.contacts);
  const lift = rate >= baseRate ? (rate - baseRate) / (1 - baseRate) : (rate - baseRate) / baseRate;
  const points = Math.round(COMPONENT_MAX.response * lift);
  if (points >= RESPONSE_PILL_POINTS) return fit(points, rate >= USUALLY_REPLIES_RATE ? "Usually replies" : "Replies more than most");
  if (points <= -RESPONSE_PILL_POINTS) return fit(points, "Few replies recorded");
  return fit(points);
}

/** Share of `known` that are `hits`, pulled towards one half so a few events say little. */
function smoothedShare(hits: number, known: number): number {
  return (hits + 0.5) / (known + 1);
}

function sum(values: Iterable<number | undefined>): number {
  let total = 0;
  for (const v of values) total += v ?? 0;
  return total;
}

/** The parts of a round that intent compares recent activity with. */
export type RoundFocus = { stage: MatchStage; sectors: readonly Sector[] };

/**
 * How much of the investor's recent activity is at the founder's stage and, when sectors are
 * chosen, in them: the mean of the two smoothed shares, from 0 to 1 (one half when unknown).
 */
export function activityFocus(evidence: IntentEvidence, input: RoundFocus): number {
  const stageHits = (evidence.byStage[input.stage] ?? 0) + (input.stage === "series_c_plus" ? (evidence.byStage.growth ?? 0) : 0);
  const shares = [smoothedShare(stageHits, sum(Object.values(evidence.byStage)))];
  if (input.sectors.length > 0) {
    shares.push(smoothedShare(sum(input.sectors.map((s) => evidence.bySector[s])), sum(Object.values(evidence.bySector))));
  }
  return sum(shares) / shares.length;
}

/**
 * Layer 5, intent. Activity is the investor's meetings and investments in the last year,
 * those in the last six months counting in full and older ones half:
 *   activity = recent + 0.5 × older,  confidence = activity / (activity + INTENT_HALF_ACTIVITY)
 * Points = round(10 × confidence × (0.5 + 0.5 × focus)), so an active investor gains half
 * the weight for being active and the rest for being active at the founder's stage and
 * sectors. Intent only rewards: quiet investors fall behind active ones without a penalty.
 */
export function intentFit(evidence: IntentEvidence | null, input: RoundFocus): Fit {
  if (!evidence || !meetsEvidenceThreshold({ outcomes: evidence.events, parties: evidence.parties })) return noEvidence();
  const activity = evidence.recentEvents + OLDER_ACTIVITY_WEIGHT * (evidence.events - evidence.recentEvents);
  const confidence = evidenceConfidence(activity, INTENT_HALF_ACTIVITY);
  const points = Math.round(COMPONENT_MAX.intent * confidence * (0.5 + 0.5 * activityFocus(evidence, input)));
  return fit(points, evidence.activeThisQuarter ? "Active this quarter" : "Active in the past year");
}

export function scoreInvestor<T extends ScoringInvestor>(
  input: MatchInput,
  investor: T,
  context: ScoringContext,
): ScoredInvestor<T> {
  const evidence = context.evidence.investors[investor.id];
  const fits: Record<ScoreComponent, Fit> = {
    stage: stageFit(input.stage, investor),
    sector: sectorFit(input.sectors, investor),
    geography: geographyFit(input.geography, investor, context.countryRegion),
    cheque: chequeFit(input.roundSizeUsd, investor),
    recency: recencyFit(investor, context.currentYear),
    keywords: keywordFit(input.keywords, investor),
    response: responseFit(evidence?.response ?? null, context.evidence.baseReplyRate),
    intent: intentFit(evidence?.intent ?? null, input),
  };
  const parts = SCORE_COMPONENTS.map((component) => ({ component, ...fits[component] }));
  const total = sum(parts.map((p) => p.points));
  return { investor, score: Math.min(100, Math.max(0, total)), total, parts };
}

const ACCELERATOR = /Accelerator/;
const NOT_ONLY_ACCELERATOR = /VC Fund|Corporate|Angel|Family|Private|Investment Firm/;

/** Accelerators that are not also a fund, corporate, angel group or firm. */
export function isAccelerator(type: string): boolean {
  return ACCELERATOR.test(type) && !NOT_ONLY_ACCELERATOR.test(type);
}

export function isAngelNetwork(type: string): boolean {
  return /Angel/.test(type);
}

export function hasStageOrSectorData(investor: ScoringInvestor): boolean {
  return Boolean(investor.stageCodes) || investor.sectors.length > 0 || investor.generalist;
}

/** Whether an investor is in view for the chosen type filter and data toggle. */
export function inMatchPool(input: MatchInput, investor: ScoringInvestor): boolean {
  if (input.onlyWithData && !hasStageOrSectorData(investor)) return false;
  switch (input.investorType) {
    case "accelerators":
      return isAccelerator(investor.type);
    case "angels":
      return isAngelNetwork(investor.type);
    case "funds":
      return !isAccelerator(investor.type);
    case "all":
      return true;
  }
}

function compareScored(a: ScoredInvestor, b: ScoredInvestor): number {
  return (
    b.total - a.total ||
    b.investor.sourceListCount - a.investor.sourceListCount ||
    (b.investor.investmentCount ?? 0) - (a.investor.investmentCount ?? 0) ||
    a.investor.id.localeCompare(b.investor.id)
  );
}

export type MatchOutcome<T extends ScoringInvestor> = {
  /** Investors left after the type filter and data toggle. */
  inView: number;
  /** Investors in view scoring at least STRONG_MATCH_SCORE. */
  strong: number;
  /** The best `limit` matches, highest first. */
  top: ScoredInvestor<T>[];
};

/** Scores every investor in view and returns the top `limit`, best first. */
export function rankInvestors<T extends ScoringInvestor>(
  input: MatchInput,
  investors: readonly T[],
  context: ScoringContext,
  limit: number,
): MatchOutcome<T> {
  const scored = investors.filter((inv) => inMatchPool(input, inv)).map((inv) => scoreInvestor(input, inv, context));
  scored.sort(compareScored);
  return {
    inView: scored.length,
    strong: scored.filter((s) => s.score >= STRONG_MATCH_SCORE).length,
    top: scored.slice(0, Math.max(0, limit)),
  };
}

/** "+6", "−3" or "0": evidence points with their sign. */
export function signedPoints(points: number): string {
  const sign = points > 0 ? "+" : points < 0 ? "−" : "";
  return `${sign}${integer(Math.abs(points))}`;
}

/** "25" for a fit component, "−10 to +10" for response, "up to +10" for intent. */
export function componentRange(component: ScoreComponent): string {
  const max = COMPONENT_MAX[component];
  const min = COMPONENT_MIN[component];
  if (min < 0) return `${signedPoints(min)} to ${signedPoints(max)}`;
  return isEvidenceComponent(component) ? `up to ${signedPoints(max)}` : integer(max);
}

export type EvidencePill = { component: EvidenceComponent; label: string; points: number };

/**
 * Reason pills for a result. Fits are fit components that scored well; gaps are fit
 * components that scored poorly on real data (missing data is not shown as a gap). Evidence
 * pills are the learning layers that moved the score, with their signed points.
 */
export function reasonPills(parts: readonly ScorePart[]): { fits: string[]; gaps: string[]; evidence: EvidencePill[] } {
  const fitParts = parts.filter((p) => !isEvidenceComponent(p.component));
  return {
    fits: fitParts.filter((p) => p.points >= 10 && p.reason).map((p) => p.reason),
    gaps: fitParts.filter((p) => p.points <= 4 && p.reason && !p.missingData).map((p) => p.reason),
    evidence: parts.flatMap(({ component, reason, points }) =>
      isEvidenceComponent(component) && reason ? [{ component, label: reason, points }] : [],
    ),
  };
}

/** Reasons in the shape the Raise pipeline stores: every component that has something to say. */
export function pipelineReasons(parts: readonly ScorePart[]): { label: string; points: number }[] {
  return parts.filter((p) => p.reason).map((p) => ({ label: p.reason, points: p.points }));
}
