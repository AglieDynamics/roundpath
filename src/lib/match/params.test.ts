import { describe, expect, it } from "vitest";
import {
  DEFAULT_MATCH_INPUT,
  MAX_ROUND_SIZE_USD,
  fromMatchProfile,
  hasMatchParams,
  matchHref,
  matchInputSchema,
  matchSearchParams,
  parseKeywords,
  parseMatchParams,
  parseRoundSize,
  toMatchProfile,
  type RawSearchParams,
} from "./params";
import type { MatchInput } from "./score";

function fromQuery(query: string): RawSearchParams {
  const raw: RawSearchParams = {};
  for (const [key, value] of new URLSearchParams(query)) {
    const current = raw[key];
    raw[key] = current === undefined ? value : Array.isArray(current) ? [...current, value] : [current, value];
  }
  return raw;
}

const full: MatchInput = {
  stage: "series_a",
  sectors: ["AI", "Health & bio"],
  geography: { kind: "country", value: "Germany" },
  roundSizeUsd: 5_000_000,
  keywords: ["developer tools", "data"],
  investorType: "funds",
  onlyWithData: false,
};

describe("parseMatchParams", () => {
  it("defaults everything for an empty URL", () => {
    expect(parseMatchParams({})).toEqual(DEFAULT_MATCH_INPUT);
  });

  it("reads every field", () => {
    const raw = fromQuery(
      "stage=series_a&sector=AI&sector=Health+%26+bio&country=Germany&round=5000000&kw=Developer+Tools,+data&type=funds&data=any",
    );
    expect(parseMatchParams(raw)).toEqual(full);
  });

  it("falls back to defaults for bad values", () => {
    const raw = fromQuery("stage=series_z&sector=Basket+weaving&round=lots&type=robots&data=maybe");
    expect(parseMatchParams(raw)).toEqual(DEFAULT_MATCH_INPUT);
  });

  it("keeps the first of repeated single values", () => {
    expect(parseMatchParams(fromQuery("stage=pre_seed&stage=seed")).stage).toBe("pre_seed");
  });

  it("keeps at most three unique, known sectors", () => {
    const raw = fromQuery("sector=AI&sector=AI&sector=Fintech&sector=Nope&sector=Consumer&sector=Edtech");
    expect(parseMatchParams(raw).sectors).toEqual(["AI", "Fintech", "Consumer"]);
  });

  it("prefers a country over a region and ignores blank places", () => {
    expect(parseMatchParams(fromQuery("region=Europe&country=France")).geography).toEqual({ kind: "country", value: "France" });
    expect(parseMatchParams(fromQuery("region=Europe&country=+")).geography).toEqual({ kind: "region", value: "Europe" });
    expect(parseMatchParams(fromQuery("region=")).geography).toBeNull();
  });

  it("clamps long places", () => {
    const geography = parseMatchParams({ region: "x".repeat(500) }).geography;
    expect(geography?.value).toHaveLength(80);
  });

  it("clamps the round size and reads shorthand", () => {
    expect(parseMatchParams({ round: "1.5m" }).roundSizeUsd).toBe(1_500_000);
    expect(parseMatchParams({ round: "999999999999" }).roundSizeUsd).toBe(MAX_ROUND_SIZE_USD);
    expect(parseMatchParams({ round: "-5" }).roundSizeUsd).toBeNull();
  });
});

describe("parseKeywords", () => {
  it("splits on commas, trims, lowercases and dedupes", () => {
    expect(parseKeywords(" AI , data,, ai, x ,Climate ")).toEqual(["ai", "data", "climate"]);
  });

  it("keeps at most ten keywords", () => {
    expect(parseKeywords(Array.from({ length: 15 }, (_, i) => `word${i}`).join(","))).toHaveLength(10);
  });
});

describe("parseRoundSize", () => {
  it("parses typed amounts to whole dollars", () => {
    expect(parseRoundSize("$1,500,000")).toBe(1_500_000);
    expect(parseRoundSize("250k")).toBe(250_000);
    expect(parseRoundSize("")).toBeNull();
    expect(parseRoundSize("0")).toBeNull();
  });
});

describe("matchSearchParams", () => {
  it("leaves defaults out", () => {
    expect(matchSearchParams(DEFAULT_MATCH_INPUT).toString()).toBe("stage=seed");
    expect(matchHref(DEFAULT_MATCH_INPUT)).toBe("/match?stage=seed");
  });

  it("round-trips through the URL", () => {
    expect(parseMatchParams(fromQuery(matchSearchParams(full).toString()))).toEqual(full);
  });

  it("is canonical: parsing then serialising gives the same string", () => {
    const query = matchSearchParams(parseMatchParams(fromQuery("kw=AI,+ai,+Data&round=1.5m&sector=Fintech"))).toString();
    expect(matchSearchParams(parseMatchParams(fromQuery(query))).toString()).toBe(query);
  });
});

describe("hasMatchParams", () => {
  it("is false for a bare link and true once any field is set", () => {
    expect(hasMatchParams({})).toBe(false);
    expect(hasMatchParams({ utm_source: "x" })).toBe(false);
    expect(hasMatchParams({ kw: "" })).toBe(true);
  });
});

describe("matchInputSchema", () => {
  it("accepts a valid input", () => {
    expect(matchInputSchema.parse(full)).toEqual(full);
  });

  it("rejects too many sectors, unknown stages and fractional round sizes", () => {
    expect(matchInputSchema.safeParse({ ...full, sectors: ["AI", "Fintech", "Consumer", "Edtech"] }).success).toBe(false);
    expect(matchInputSchema.safeParse({ ...full, stage: "growth" }).success).toBe(false);
    expect(matchInputSchema.safeParse({ ...full, roundSizeUsd: 1.5 }).success).toBe(false);
  });
});

describe("match profiles", () => {
  it("round-trip, including the data toggle in both states", () => {
    expect(fromMatchProfile(toMatchProfile(full))).toEqual(full);
    expect(fromMatchProfile(toMatchProfile({ ...full, onlyWithData: !full.onlyWithData }))).toEqual({
      ...full,
      onlyWithData: !full.onlyWithData,
    });
  });

  it("store geography with its kind", () => {
    expect(toMatchProfile(full).geography).toBe("country:Germany");
    expect(toMatchProfile({ ...full, geography: { kind: "region", value: "Europe" } }).geography).toBe("region:Europe");
  });

  it("match growth-stage profiles as Series C+ and tolerate stale values", () => {
    const input = fromMatchProfile({
      stage: "growth",
      sectors: ["AI", "Retired sector"],
      geography: "planet:Mars",
      roundSizeUsd: 20_000_000,
      keywords: null,
      investorTypes: "unknown",
      onlyWithData: true,
    });
    expect(input).toEqual({
      ...DEFAULT_MATCH_INPUT,
      stage: "series_c_plus",
      sectors: ["AI"],
      roundSizeUsd: 20_000_000,
    });
  });
});
