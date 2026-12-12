/**
 * Sourcing fit: how well a listed startup fits an investor's thesis, out of 100. Weights
 * from the spec: stage 35, sector 35, geography 15, round size 15. A part the thesis leaves
 * open scores in full; a part the listing leaves blank earns a small neutral score. Pure.
 */
import { money } from "@/lib/format";
import { COMPANY_STAGE_LABEL, COMPANY_STAGES, type CompanyStage } from "@/lib/taxonomy";

export const FIT_COMPONENTS = ["stage", "sector", "geography", "roundSize"] as const;
export type FitComponent = (typeof FIT_COMPONENTS)[number];

export const FIT_WEIGHT: Record<FitComponent, number> = { stage: 35, sector: 35, geography: 15, roundSize: 15 };

export const FIT_COMPONENT_LABEL: Record<FitComponent, string> = {
  stage: "Stage",
  sector: "Sector",
  geography: "Geography",
  roundSize: "Round size",
};

/** Listings scoring this or more go in the weekly digest. */
export const STRONG_FIT_SCORE = 70;

/** Points for a stage next to one in the thesis. */
const ADJACENT_STAGE_POINTS = 15;
/** Sector points: a shared sector earns the base, the rest scales with the share of the listing's sectors that fit. */
const SECTOR_BASE_POINTS = 25;
/** Points for a country in the same region as one in the thesis. */
const SAME_REGION_POINTS = 8;
/** Points for a round within half again of the thesis range. */
const NEAR_RANGE_POINTS = 8;
/** Neutral points when the listing leaves a detail blank. */
const MISSING_SECTOR_POINTS = 10;
const MISSING_DETAIL_POINTS = 5;
/** How far outside the round range still counts as near it. */
const NEAR_RANGE_FACTOR = 0.5;

export type FitThesis = {
  stages: readonly CompanyStage[];
  sectors: readonly string[];
  countries: readonly string[];
  currency: string;
  roundMin: number | null;
  roundMax: number | null;
};

export type FitListing = {
  stage: CompanyStage;
  sectors: readonly string[];
  country: string | null;
  roundSize: number | null;
  currency: string;
};

export type FitPart = { component: FitComponent; points: number; max: number; reason: string };
export type Fit = { score: number; parts: FitPart[] };

type Scored = { points: number; reason: string };

export function stageFit(thesis: FitThesis, listing: FitListing): Scored {
  const max = FIT_WEIGHT.stage;
  const label = COMPANY_STAGE_LABEL[listing.stage];
  if (thesis.stages.length === 0) return { points: max, reason: "You invest at any stage" };
  if (thesis.stages.includes(listing.stage)) return { points: max, reason: label };
  const at = COMPANY_STAGES.indexOf(listing.stage);
  const adjacent = thesis.stages.some((s) => Math.abs(COMPANY_STAGES.indexOf(s) - at) === 1);
  return adjacent
    ? { points: ADJACENT_STAGE_POINTS, reason: `${label}, next to your stages` }
    : { points: 0, reason: `${label} is outside your stages` };
}

export function sectorFit(thesis: FitThesis, listing: FitListing): Scored {
  const max = FIT_WEIGHT.sector;
  if (thesis.sectors.length === 0) return { points: max, reason: "You invest in any sector" };
  if (listing.sectors.length === 0) return { points: MISSING_SECTOR_POINTS, reason: "No sectors listed" };
  const hits = listing.sectors.filter((s) => thesis.sectors.includes(s));
  if (hits.length === 0) return { points: 0, reason: "Outside your sectors" };
  const share = hits.length / listing.sectors.length;
  return { points: Math.round(SECTOR_BASE_POINTS + (max - SECTOR_BASE_POINTS) * share), reason: hits.join(", ") };
}

export function geographyFit(thesis: FitThesis, listing: FitListing, countryRegion: Readonly<Record<string, string>>): Scored {
  const max = FIT_WEIGHT.geography;
  if (thesis.countries.length === 0) return { points: max, reason: "You invest anywhere" };
  if (!listing.country) return { points: MISSING_DETAIL_POINTS, reason: "Country not listed" };
  if (thesis.countries.includes(listing.country)) return { points: max, reason: listing.country };
  const region = countryRegion[listing.country];
  if (region && thesis.countries.some((c) => countryRegion[c] === region)) {
    return { points: SAME_REGION_POINTS, reason: `${listing.country}, in ${region} like your countries` };
  }
  return { points: 0, reason: `${listing.country} is outside your countries` };
}

export function roundSizeFit(thesis: FitThesis, listing: FitListing): Scored {
  const max = FIT_WEIGHT.roundSize;
  if (thesis.roundMin === null && thesis.roundMax === null) return { points: max, reason: "Any round size" };
  if (listing.roundSize === null) return { points: MISSING_DETAIL_POINTS, reason: "Round size not listed" };
  // Without an exchange rate the sizes can't be compared, so the part stays neutral.
  if (listing.currency !== thesis.currency) {
    return { points: MISSING_DETAIL_POINTS, reason: `Round in ${listing.currency}, your range is in ${thesis.currency}` };
  }
  const size = listing.roundSize;
  const min = thesis.roundMin ?? 0;
  const top = thesis.roundMax ?? Infinity;
  const amount = money(size, listing.currency);
  if (size >= min && size <= top) return { points: max, reason: amount };
  if (size >= min * (1 - NEAR_RANGE_FACTOR) && size <= top * (1 + NEAR_RANGE_FACTOR)) {
    return { points: NEAR_RANGE_POINTS, reason: `${amount}, close to your range` };
  }
  return { points: 0, reason: `${amount} is outside your range` };
}

/** The fit of one listing against a thesis, with a reason per part. */
export function scoreListing(thesis: FitThesis, listing: FitListing, countryRegion: Readonly<Record<string, string>>): Fit {
  const scored: Record<FitComponent, Scored> = {
    stage: stageFit(thesis, listing),
    sector: sectorFit(thesis, listing),
    geography: geographyFit(thesis, listing, countryRegion),
    roundSize: roundSizeFit(thesis, listing),
  };
  const parts = FIT_COMPONENTS.map((component) => ({ component, max: FIT_WEIGHT[component], ...scored[component] }));
  return { score: parts.reduce((sum, p) => sum + p.points, 0), parts };
}

/** Listings with their fit, best first; ties go to the most recently published. */
export function rankListings<T extends FitListing & { name: string; publishedAt: Date | null }>(
  listings: readonly T[],
  thesis: FitThesis,
  countryRegion: Readonly<Record<string, string>>,
): { listing: T; fit: Fit }[] {
  return listings
    .map((listing) => ({ listing, fit: scoreListing(thesis, listing, countryRegion) }))
    .sort(
      (a, b) =>
        b.fit.score - a.fit.score ||
        (b.listing.publishedAt?.getTime() ?? 0) - (a.listing.publishedAt?.getTime() ?? 0) ||
        a.listing.name.localeCompare(b.listing.name),
    );
}
