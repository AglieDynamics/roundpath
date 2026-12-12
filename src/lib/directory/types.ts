/** Directory investor shapes and display helpers. Pure; safe for client and server. */
import { z } from "zod";
import type { ScoringInvestor } from "@/lib/match/score";
import { DIRECTORY_STAGE_LABEL } from "@/lib/taxonomy";

/** Directory ids look like ORG-00002. */
export const investorIdSchema = z.string().regex(/^ORG-\d{1,8}$/, "Choose an investor from the directory.");

/** What lists, cards and Match need from an investor; the profile page loads the rest. */
export type DirectoryInvestor = ScoringInvestor & {
  location: string | null;
  website: string | null;
  faviconUrl: string | null;
  linkedinUrl: string | null;
  chequeText: string | null;
};

export type Facet = { value: string; count: number };

/** A founder workspace the signed-in person can add investors to. */
export type PipelineWorkspace = {
  slug: string;
  name: string;
  /** The plan includes Raise CRM with write access (not free, not read-only). */
  hasRaiseCrm: boolean;
};

export type DirectoryFacets = {
  regions: string[];
  /** Most investors first. */
  countries: Facet[];
  /** Most investors first. */
  types: Facet[];
};

export type DirectoryData = {
  investors: DirectoryInvestor[];
  countryRegion: Record<string, string>;
  facets: DirectoryFacets;
  /** Calendar year when the data was loaded; fund vintages are scored against it. */
  asOfYear: number;
};

/** "PSA" to ["Pre-seed", "Seed", "Series A"], skipping unknown codes. */
export function stageLabels(codes: string | null): string[] {
  return [...(codes ?? "")].flatMap((code) => {
    const label = DIRECTORY_STAGE_LABEL[code];
    return label ? [label] : [];
  });
}

/** "VC Fund · Berlin, Germany" */
export function typeAndLocation(investor: { type: string; location: string | null }): string {
  return [investor.type, investor.location].filter(Boolean).join(" · ");
}

/** Up to two initials from a firm name, for avatars without a logo. */
export function initials(name: string): string {
  const letters = name
    .replace(/[^\p{L}\p{N} ]/gu, "")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
  return letters || "?";
}

/** Host name without "www." for link text, e.g. "point9.com". */
export function displayHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Counts each value and sorts by count, then name. */
function countBy(values: Iterable<string>): Facet[] {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

export function buildFacets(investors: readonly DirectoryInvestor[]): DirectoryFacets {
  const regions = new Set<string>();
  const countries: string[] = [];
  for (const inv of investors) {
    if (inv.region) regions.add(inv.region);
    if (inv.country) countries.push(inv.country);
  }
  return {
    regions: [...regions].sort((a, b) => a.localeCompare(b)),
    countries: countBy(countries),
    types: countBy(investors.map((inv) => inv.type)),
  };
}

/** Country to region as recorded in the directory (the last record wins, as on the original site). */
export function countryRegionMap(investors: readonly DirectoryInvestor[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const inv of investors) if (inv.country && inv.region) map[inv.country] = inv.region;
  return map;
}
