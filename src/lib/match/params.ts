/**
 * Match inputs in the URL, in server action payloads and in the saved match profile.
 * Pure; safe for client and server. URL parsing never fails: bad values fall back to the
 * defaults and long values are clamped, so any shared link renders.
 */
import { z } from "zod";
import { parseAmount } from "@/lib/format";
import { SECTORS, type CompanyStage, type Sector } from "@/lib/taxonomy";
import { INVESTOR_TYPE_FILTERS, MATCH_STAGES, type Geography, type MatchInput, type MatchStage } from "./score";

export type RawSearchParams = Record<string, string | string[] | undefined>;

export const MAX_MATCH_SECTORS = 3;
export const MAX_KEYWORDS = 10;
const MAX_KEYWORD_LENGTH = 60;
const MAX_PLACE_LENGTH = 80;
/** Bound on raw keyword text; well above the longest canonical list, so parsing is idempotent. */
const MAX_KEYWORD_TEXT_LENGTH = 1000;
/** $10B: larger round sizes are clamped. */
export const MAX_ROUND_SIZE_USD = 10_000_000_000;

export const DEFAULT_MATCH_INPUT: MatchInput = {
  stage: "seed",
  sectors: [],
  geography: null,
  roundSizeUsd: null,
  keywords: [],
  investorType: "all",
  onlyWithData: true,
};

/** URL keys Match reads. */
const KEYS = { stage: "stage", sector: "sector", region: "region", country: "country", round: "round", keywords: "kw", type: "type", data: "data" } as const;

/** "Investors with any data" is the only non-default value of the data toggle. */
const ANY_DATA = "any";

function first(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : value;
}

function list(value: unknown): unknown[] {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

/** Comma-separated keywords to unique lower-case phrases of two characters or more. */
export function parseKeywords(text: string): string[] {
  const phrases = text
    .slice(0, MAX_KEYWORD_TEXT_LENGTH)
    .split(",")
    .map((k) => k.trim().toLowerCase().slice(0, MAX_KEYWORD_LENGTH))
    .filter((k) => k.length > 1);
  return [...new Set(phrases)].slice(0, MAX_KEYWORDS);
}

export function keywordsText(keywords: readonly string[]): string {
  return keywords.join(", ");
}

/** Typed or pasted round sizes ("1.5m", "$500,000") to whole dollars, clamped; null when unusable. */
export function parseRoundSize(text: string): number | null {
  const value = parseAmount(text);
  if (value == null || value < 1) return null;
  return Math.round(Math.min(value, MAX_ROUND_SIZE_USD));
}

const sectorSet: ReadonlySet<string> = new Set(SECTORS);

function isSector(value: unknown): value is Sector {
  return typeof value === "string" && sectorSet.has(value);
}

const place = z.preprocess(first, z.string().transform((s) => s.trim().slice(0, MAX_PLACE_LENGTH) || null)).catch(null);

const searchParamsSchema = z.object({
  [KEYS.stage]: z.preprocess(first, z.enum(MATCH_STAGES)).catch(DEFAULT_MATCH_INPUT.stage),
  [KEYS.sector]: z
    .preprocess(list, z.array(z.unknown()))
    .transform((values) => [...new Set(values.filter(isSector))].slice(0, MAX_MATCH_SECTORS))
    .catch([]),
  [KEYS.region]: place,
  [KEYS.country]: place,
  [KEYS.round]: z.preprocess(first, z.string().transform(parseRoundSize)).catch(null),
  [KEYS.keywords]: z.preprocess(first, z.string().transform(parseKeywords)).catch([]),
  [KEYS.type]: z.preprocess(first, z.enum(INVESTOR_TYPE_FILTERS)).catch(DEFAULT_MATCH_INPUT.investorType),
  [KEYS.data]: z.preprocess(first, z.string().transform((v) => v !== ANY_DATA)).catch(DEFAULT_MATCH_INPUT.onlyWithData),
});

/** Match input from the page's search params. A country wins over a region when both are set. */
export function parseMatchParams(raw: RawSearchParams): MatchInput {
  const p = searchParamsSchema.parse(raw);
  const country = p[KEYS.country];
  const region = p[KEYS.region];
  const geography: Geography | null = country
    ? { kind: "country", value: country }
    : region
      ? { kind: "region", value: region }
      : null;
  return {
    stage: p[KEYS.stage],
    sectors: p[KEYS.sector],
    geography,
    roundSizeUsd: p[KEYS.round],
    keywords: p[KEYS.keywords],
    investorType: p[KEYS.type],
    onlyWithData: p[KEYS.data],
  };
}

/** Whether the URL carries any Match input at all (a bare /match link). */
export function hasMatchParams(raw: RawSearchParams): boolean {
  return Object.values(KEYS).some((key) => raw[key] !== undefined);
}

/** Canonical query string for an input; defaults are left out, so equal inputs give equal strings. */
export function matchSearchParams(input: MatchInput): URLSearchParams {
  const params = new URLSearchParams();
  params.set(KEYS.stage, input.stage);
  for (const sector of input.sectors) params.append(KEYS.sector, sector);
  if (input.geography) params.set(input.geography.kind === "country" ? KEYS.country : KEYS.region, input.geography.value);
  if (input.roundSizeUsd) params.set(KEYS.round, String(input.roundSizeUsd));
  if (input.keywords.length > 0) params.set(KEYS.keywords, keywordsText(input.keywords));
  if (input.investorType !== DEFAULT_MATCH_INPUT.investorType) params.set(KEYS.type, input.investorType);
  if (!input.onlyWithData) params.set(KEYS.data, ANY_DATA);
  return params;
}

export function matchHref(input: MatchInput): string {
  return `/match?${matchSearchParams(input).toString()}`;
}

/** Strict validation for Match input sent to server actions. */
export const matchInputSchema = z.object({
  stage: z.enum(MATCH_STAGES),
  sectors: z.array(z.enum(SECTORS)).max(MAX_MATCH_SECTORS),
  geography: z
    .object({ kind: z.enum(["region", "country"]), value: z.string().trim().min(1).max(MAX_PLACE_LENGTH) })
    .nullable(),
  roundSizeUsd: z.number().int().positive().max(MAX_ROUND_SIZE_USD).nullable(),
  keywords: z.array(z.string().trim().toLowerCase().min(2).max(MAX_KEYWORD_LENGTH)).max(MAX_KEYWORDS),
  investorType: z.enum(INVESTOR_TYPE_FILTERS),
  onlyWithData: z.boolean(),
}) satisfies z.ZodType<MatchInput>;

/** The match_profiles row a Match input is saved as. Geography is stored as "region:…" or "country:…". */
export type MatchProfileValues = {
  stage: CompanyStage;
  sectors: string[];
  geography: string | null;
  roundSizeUsd: number | null;
  keywords: string | null;
  investorTypes: string | null;
  onlyWithData: boolean;
};

export function toMatchProfile(input: MatchInput): MatchProfileValues {
  return {
    stage: input.stage,
    sectors: input.sectors,
    geography: input.geography ? `${input.geography.kind}:${input.geography.value}` : null,
    roundSizeUsd: input.roundSizeUsd,
    keywords: input.keywords.length > 0 ? keywordsText(input.keywords) : null,
    investorTypes: input.investorType,
    onlyWithData: input.onlyWithData,
  };
}

/** Stage of a saved profile on Match's scale: growth rounds are matched as Series C+. */
function profileStage(stage: CompanyStage): MatchStage {
  return stage === "growth" ? "series_c_plus" : stage;
}

/** Match input from a saved profile, through the same tolerant parsing as the URL. */
export function fromMatchProfile(profile: MatchProfileValues): MatchInput {
  const [kind, ...rest] = (profile.geography ?? "").split(":");
  const value = rest.join(":");
  return parseMatchParams({
    [KEYS.stage]: profileStage(profile.stage),
    [KEYS.sector]: profile.sectors,
    [KEYS.region]: kind === "region" ? value : undefined,
    [KEYS.country]: kind === "country" ? value : undefined,
    [KEYS.round]: profile.roundSizeUsd == null ? undefined : String(profile.roundSizeUsd),
    [KEYS.keywords]: profile.keywords ?? undefined,
    [KEYS.type]: profile.investorTypes ?? undefined,
    [KEYS.data]: profile.onlyWithData ? undefined : ANY_DATA,
  });
}
