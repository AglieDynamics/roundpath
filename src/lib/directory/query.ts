/**
 * Directory search: URL parsing, filters, sorting and pages, ported from the original site.
 * Pure; safe for client and server. URL parsing never fails: bad values fall back to the
 * defaults and long values are clamped.
 */
import { z } from "zod";
import type { RawSearchParams } from "@/lib/match/params";
import { MATCH_STAGE_CODE, MATCH_STAGES, type MatchStage } from "@/lib/match/score";
import { COMPANY_STAGE_LABEL, SECTORS, type Sector } from "@/lib/taxonomy";
import type { DirectoryFacets, DirectoryInvestor } from "./types";

export const DIRECTORY_SORTS = ["complete", "name", "investments", "newest"] as const;
export type DirectorySort = (typeof DIRECTORY_SORTS)[number];

export const DIRECTORY_SORT_LABEL: Record<DirectorySort, string> = {
  complete: "Most complete",
  name: "Name A–Z",
  investments: "Most investments",
  newest: "Newest fund",
};

export const DIRECTORY_PAGE_SIZE = 24;
const MAX_QUERY_LENGTH = 100;
const MAX_VALUE_LENGTH = 80;
const MAX_PAGE = 10_000;

export type DirectoryQuery = {
  q: string;
  stages: MatchStage[];
  sectors: Sector[];
  region: string | null;
  country: string | null;
  type: string | null;
  hasWebsite: boolean;
  withData: boolean;
  sort: DirectorySort;
  /** 1-based. */
  page: number;
};

export const DEFAULT_DIRECTORY_QUERY: DirectoryQuery = {
  q: "",
  stages: [],
  sectors: [],
  region: null,
  country: null,
  type: null,
  hasWebsite: false,
  withData: false,
  sort: "complete",
  page: 1,
};

const KEYS = {
  q: "q",
  stage: "stage",
  sector: "sector",
  region: "region",
  country: "country",
  type: "type",
  web: "web",
  data: "data",
  sort: "sort",
  page: "page",
} as const;

const ON = "1";

function first(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : value;
}

function list(value: unknown): unknown[] {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

/** Unique allowed values, in the canonical order of `allowed`. */
function pick<T extends string>(values: unknown[], allowed: readonly T[]): T[] {
  return allowed.filter((a) => values.includes(a));
}

/** Keyword search text as the URL keeps it: trimmed and clamped. */
export function cleanSearchText(text: string): string {
  return text.trim().slice(0, MAX_QUERY_LENGTH);
}
const optionalText = z.preprocess(first, z.string().transform((s) => s.trim().slice(0, MAX_VALUE_LENGTH) || null)).catch(null);
const flag = z.preprocess(first, z.string().transform((v) => v === ON)).catch(false);

const searchParamsSchema = z.object({
  [KEYS.q]: z.preprocess(first, z.string().transform(cleanSearchText)).catch(""),
  [KEYS.stage]: z.preprocess(list, z.array(z.unknown())).transform((v) => pick(v, MATCH_STAGES)).catch([]),
  [KEYS.sector]: z.preprocess(list, z.array(z.unknown())).transform((v) => pick(v, SECTORS)).catch([]),
  [KEYS.region]: optionalText,
  [KEYS.country]: optionalText,
  [KEYS.type]: optionalText,
  [KEYS.web]: flag,
  [KEYS.data]: flag,
  [KEYS.sort]: z.preprocess(first, z.enum(DIRECTORY_SORTS)).catch(DEFAULT_DIRECTORY_QUERY.sort),
  [KEYS.page]: z.preprocess(first, z.coerce.number().int().min(1).transform((n) => Math.min(n, MAX_PAGE))).catch(1),
});

export function parseDirectoryParams(raw: RawSearchParams): DirectoryQuery {
  const p = searchParamsSchema.parse(raw);
  return {
    q: p[KEYS.q],
    stages: p[KEYS.stage],
    sectors: p[KEYS.sector],
    region: p[KEYS.region],
    country: p[KEYS.country],
    type: p[KEYS.type],
    hasWebsite: p[KEYS.web],
    withData: p[KEYS.data],
    sort: p[KEYS.sort],
    page: p[KEYS.page],
  };
}

/** Canonical query string; defaults are left out. */
export function directorySearchParams(query: DirectoryQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.q) params.set(KEYS.q, query.q);
  for (const stage of query.stages) params.append(KEYS.stage, stage);
  for (const sector of query.sectors) params.append(KEYS.sector, sector);
  if (query.region) params.set(KEYS.region, query.region);
  if (query.country) params.set(KEYS.country, query.country);
  if (query.type) params.set(KEYS.type, query.type);
  if (query.hasWebsite) params.set(KEYS.web, ON);
  if (query.withData) params.set(KEYS.data, ON);
  if (query.sort !== DEFAULT_DIRECTORY_QUERY.sort) params.set(KEYS.sort, query.sort);
  if (query.page > 1) params.set(KEYS.page, String(query.page));
  return params;
}

export function directoryHref(query: DirectoryQuery): string {
  const search = directorySearchParams(query).toString();
  return search ? `/directory?${search}` : "/directory";
}

/** Drops a region, country or type the directory doesn't have, so selects never show a ghost value. */
export function constrainToFacets(query: DirectoryQuery, facets: DirectoryFacets): DirectoryQuery {
  const known = (value: string | null, values: readonly string[]) => (value && values.includes(value) ? value : null);
  return {
    ...query,
    region: known(query.region, facets.regions),
    country: known(
      query.country,
      facets.countries.map((f) => f.value),
    ),
    type: known(
      query.type,
      facets.types.map((f) => f.value),
    ),
  };
}

/** An early-stage ("E") investor counts for pre-seed to Series A; Series C+ includes D. */
export function backsStage(stageCodes: string | null, stage: MatchStage): boolean {
  const codes = stageCodes ?? "";
  const code = MATCH_STAGE_CODE[stage];
  return codes.includes(code) || (code === "C" && /[CD]/.test(codes)) || (codes.includes("E") && "PSA".includes(code));
}

function searchText(inv: DirectoryInvestor): string {
  return `${inv.name} ${inv.description ?? ""} ${inv.sectorFocusText ?? ""} ${inv.location ?? ""} ${inv.type}`.toLowerCase();
}

export function filterInvestors(investors: readonly DirectoryInvestor[], query: DirectoryQuery): DirectoryInvestor[] {
  const q = query.q.toLowerCase();
  return investors.filter(
    (inv) =>
      (query.stages.length === 0 || query.stages.some((st) => backsStage(inv.stageCodes, st))) &&
      (query.sectors.length === 0 || query.sectors.some((s) => inv.sectors.includes(s))) &&
      (!query.region || inv.region === query.region) &&
      (!query.country || inv.country === query.country) &&
      (!query.type || inv.type === query.type) &&
      (!query.hasWebsite || Boolean(inv.website)) &&
      (!query.withData || Boolean(inv.stageCodes) || inv.sectors.length > 0) &&
      (!q || searchText(inv).includes(q)),
  );
}

/** How much the directory knows about an investor; ranks "Most complete". */
export function completeness(inv: DirectoryInvestor): number {
  return (
    (inv.stageCodes ? 2 : 0) +
    (inv.sectors.length > 0 ? 2 : 0) +
    (inv.website ? 1 : 0) +
    (inv.description ? 1 : 0) +
    (inv.fundSizeText ? 1 : 0) +
    (inv.chequeText ? 1 : 0) +
    inv.sourceListCount * 0.5
  );
}

const COMPARE: Record<DirectorySort, (a: DirectoryInvestor, b: DirectoryInvestor) => number> = {
  complete: (a, b) => completeness(b) - completeness(a),
  name: (a, b) => a.name.localeCompare(b.name),
  investments: (a, b) => (b.investmentCount ?? 0) - (a.investmentCount ?? 0),
  newest: (a, b) => (b.fundYear ?? 0) - (a.fundYear ?? 0) || completeness(b) - completeness(a),
};

/** A sorted copy; ties keep directory order. */
export function sortInvestors(investors: readonly DirectoryInvestor[], sort: DirectorySort): DirectoryInvestor[] {
  return [...investors].sort(COMPARE[sort]);
}

export type DirectoryPage = {
  items: DirectoryInvestor[];
  total: number;
  page: number;
  pageCount: number;
  /** 1-based position of the first and last item shown, 0 when empty. */
  from: number;
  to: number;
};

/** One page of results; a page past the end shows the last page. */
export function paginate(investors: readonly DirectoryInvestor[], page: number, size = DIRECTORY_PAGE_SIZE): DirectoryPage {
  const total = investors.length;
  const pageCount = Math.max(1, Math.ceil(total / size));
  const current = Math.min(Math.max(1, page), pageCount);
  const start = (current - 1) * size;
  const items = investors.slice(start, start + size);
  return { items, total, page: current, pageCount, from: items.length ? start + 1 : 0, to: start + items.length };
}

/** Page numbers to link, with "gap" where pages are skipped: 1 … 4 5 6 … 20. */
export function pageWindow(page: number, pageCount: number, radius = 1): (number | "gap")[] {
  const pages = new Set([1, pageCount]);
  for (let p = page - radius; p <= page + radius; p++) if (p >= 1 && p <= pageCount) pages.add(p);
  const sorted = [...pages].sort((a, b) => a - b);
  return sorted.flatMap((p, i) => (i > 0 && p - (sorted[i - 1] ?? p) > 1 ? ["gap" as const, p] : [p]));
}

export type ActiveFilter = { key: string; label: string; without: DirectoryQuery };

/** Each applied filter with the query that removes it (back to page 1). */
export function activeFilters(query: DirectoryQuery): ActiveFilter[] {
  const base = { ...query, page: 1 };
  const filters: ActiveFilter[] = [];
  if (query.q) filters.push({ key: "q", label: `“${query.q}”`, without: { ...base, q: "" } });
  for (const stage of query.stages) {
    filters.push({
      key: `stage:${stage}`,
      label: COMPANY_STAGE_LABEL[stage],
      without: { ...base, stages: query.stages.filter((s) => s !== stage) },
    });
  }
  for (const sector of query.sectors) {
    filters.push({ key: `sector:${sector}`, label: sector, without: { ...base, sectors: query.sectors.filter((s) => s !== sector) } });
  }
  if (query.region) filters.push({ key: "region", label: query.region, without: { ...base, region: null } });
  if (query.country) filters.push({ key: "country", label: query.country, without: { ...base, country: null } });
  if (query.type) filters.push({ key: "type", label: query.type, without: { ...base, type: null } });
  if (query.hasWebsite) filters.push({ key: "web", label: "Has a website", without: { ...base, hasWebsite: false } });
  if (query.withData) filters.push({ key: "data", label: "Has stage or sector data", without: { ...base, withData: false } });
  return filters;
}

/** The query with every filter cleared, keeping the sort. */
export function clearedQuery(query: DirectoryQuery): DirectoryQuery {
  return { ...DEFAULT_DIRECTORY_QUERY, sort: query.sort };
}
