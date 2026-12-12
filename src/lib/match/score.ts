/**
 * Match scoring, ported from the original RoundPath.tech site. Pure and safe for client and
 * server. A score adds six components: stage 25, sector 25, geography 15, cheque size 15,
 * recency 10 and keywords 10. Missing data earns a small neutral score, so a sparse profile
 * is neither rewarded nor buried. A score is a fit on paper, not evidence of interest.
 */
import { money } from "@/lib/format";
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

export const SCORE_COMPONENTS = ["stage", "sector", "geography", "cheque", "recency", "keywords"] as const;
export type ScoreComponent = (typeof SCORE_COMPONENTS)[number];

export const COMPONENT_MAX: Record<ScoreComponent, number> = {
  stage: 25,
  sector: 25,
  geography: 15,
  cheque: 15,
  recency: 10,
  keywords: 10,
};

export const COMPONENT_LABEL: Record<ScoreComponent, string> = {
  stage: "Stage",
  sector: "Sector",
  geography: "Geography",
  cheque: "Cheque size",
  recency: "Recency",
  keywords: "Keywords",
};

/** Scores of 70 or more are counted as strong matches. */
export const STRONG_MATCH_SCORE = 70;

export type ScorePart = {
  component: ScoreComponent;
  points: number;
  /** Why the points were given, in sentence case; empty when there is nothing to say. */
  reason: string;
  /** The investor's record lacks the data this component needs. */
  missingData: boolean;
};

export type ScoredInvestor<T extends ScoringInvestor = ScoringInvestor> = {
  investor: T;
  score: number;
  parts: ScorePart[];
};

export type ScoringContext = {
  /** Country to region, learned from the directory, for "same region" geography fits. */
  countryRegion: Readonly<Record<string, string>>;
  /** Fund vintages are judged against this year. */
  currentYear: number;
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

export function scoreInvestor<T extends ScoringInvestor>(
  input: MatchInput,
  investor: T,
  context: ScoringContext,
): ScoredInvestor<T> {
  const fits: Record<ScoreComponent, Fit> = {
    stage: stageFit(input.stage, investor),
    sector: sectorFit(input.sectors, investor),
    geography: geographyFit(input.geography, investor, context.countryRegion),
    cheque: chequeFit(input.roundSizeUsd, investor),
    recency: recencyFit(investor, context.currentYear),
    keywords: keywordFit(input.keywords, investor),
  };
  const parts = SCORE_COMPONENTS.map((component) => ({ component, ...fits[component] }));
  return { investor, score: parts.reduce((sum, p) => sum + p.points, 0), parts };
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
    b.score - a.score ||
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

/**
 * Reason pills for a result: fits are components that scored well; gaps are components
 * that scored poorly on real data (missing data is not shown as a gap).
 */
export function reasonPills(parts: readonly ScorePart[]): { fits: string[]; gaps: string[] } {
  return {
    fits: parts.filter((p) => p.points >= 10 && p.reason).map((p) => p.reason),
    gaps: parts.filter((p) => p.points <= 4 && p.reason && !p.missingData).map((p) => p.reason),
  };
}

/** Reasons in the shape the Raise pipeline stores: every component that has something to say. */
export function pipelineReasons(parts: readonly ScorePart[]): { label: string; points: number }[] {
  return parts.filter((p) => p.reason).map((p) => ({ label: p.reason, points: p.points }));
}
