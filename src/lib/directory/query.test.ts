import { describe, expect, it } from "vitest";
import {
  DEFAULT_DIRECTORY_QUERY,
  activeFilters,
  backsStage,
  clearedQuery,
  completeness,
  constrainToFacets,
  directoryHref,
  directorySearchParams,
  filterInvestors,
  pageWindow,
  paginate,
  parseDirectoryParams,
  sortInvestors,
  type DirectoryQuery,
} from "./query";
import { buildFacets, countryRegionMap, type DirectoryInvestor } from "./types";

function investor(overrides: Partial<DirectoryInvestor> = {}): DirectoryInvestor {
  return {
    id: "ORG-00001",
    name: "Example Ventures",
    type: "VC Fund",
    country: null,
    region: null,
    location: null,
    website: null,
    faviconUrl: null,
    linkedinUrl: null,
    chequeText: null,
    stageCodes: null,
    sectors: [],
    generalist: false,
    investmentGeography: null,
    chequeMinUsd: null,
    chequeMaxUsd: null,
    fundSizeText: null,
    fundSizeUsdM: null,
    fundYear: null,
    investingNow: null,
    description: null,
    sectorFocusText: null,
    sourceListCount: 1,
    investmentCount: null,
    ...overrides,
  };
}

const query = (overrides: Partial<DirectoryQuery> = {}): DirectoryQuery => ({ ...DEFAULT_DIRECTORY_QUERY, ...overrides });

describe("parseDirectoryParams", () => {
  it("defaults an empty URL", () => {
    expect(parseDirectoryParams({})).toEqual(DEFAULT_DIRECTORY_QUERY);
  });

  it("reads every field", () => {
    const parsed = parseDirectoryParams({
      q: "  climate ",
      stage: ["series_a", "seed"],
      sector: "AI",
      region: "Europe",
      country: "France",
      type: "VC Fund",
      web: "1",
      data: "1",
      sort: "newest",
      page: "3",
    });
    expect(parsed).toEqual({
      q: "climate",
      stages: ["seed", "series_a"],
      sectors: ["AI"],
      region: "Europe",
      country: "France",
      type: "VC Fund",
      hasWebsite: true,
      withData: true,
      sort: "newest",
      page: 3,
    });
  });

  it("defaults and clamps bad values", () => {
    const parsed = parseDirectoryParams({
      q: "x".repeat(300),
      stage: ["series_q"],
      sector: ["Nope"],
      web: "yes",
      sort: "random",
      page: "-2",
    });
    expect(parsed.q).toHaveLength(100);
    expect(parsed.stages).toEqual([]);
    expect(parsed.sectors).toEqual([]);
    expect(parsed.hasWebsite).toBe(false);
    expect(parsed.sort).toBe("complete");
    expect(parsed.page).toBe(1);
    expect(parseDirectoryParams({ page: "2.5" }).page).toBe(1);
    expect(parseDirectoryParams({ page: "999999" }).page).toBe(10_000);
  });

  it("round-trips through the URL", () => {
    const q = query({ q: "ai", stages: ["seed"], sectors: ["Fintech", "AI"], country: "Spain", hasWebsite: true, sort: "name", page: 2 });
    const raw = Object.fromEntries(
      [...new Set(directorySearchParams(q).keys())].map((key) => [key, directorySearchParams(q).getAll(key)]),
    );
    expect(parseDirectoryParams(raw)).toEqual({ ...q, sectors: ["AI", "Fintech"] });
  });
});

describe("directoryHref", () => {
  it("is bare with no filters", () => {
    expect(directoryHref(DEFAULT_DIRECTORY_QUERY)).toBe("/directory");
    expect(directoryHref(query({ page: 2 }))).toBe("/directory?page=2");
  });
});

describe("constrainToFacets", () => {
  it("drops places and types the directory doesn't have", () => {
    const facets = buildFacets([investor({ region: "Europe", country: "France", type: "VC Fund" })]);
    const constrained = constrainToFacets(query({ region: "Atlantis", country: "France", type: "Pirates" }), facets);
    expect(constrained).toMatchObject({ region: null, country: "France", type: null });
  });
});

describe("backsStage", () => {
  it("matches exact codes, D for Series C+, and early-stage for pre-seed to Series A", () => {
    expect(backsStage("S", "seed")).toBe(true);
    expect(backsStage("D", "series_c_plus")).toBe(true);
    expect(backsStage("E", "pre_seed")).toBe(true);
    expect(backsStage("E", "series_b")).toBe(false);
    expect(backsStage(null, "seed")).toBe(false);
  });
});

describe("filterInvestors", () => {
  const a = investor({ id: "a", name: "Alpha Capital", stageCodes: "PS", sectors: ["AI"], region: "Europe", country: "France", website: "https://a.vc" });
  const b = investor({ id: "b", name: "Beta Partners", type: "Accelerator", stageCodes: "B", description: "Climate hardware", region: "Asia" });
  const c = investor({ id: "c", name: "Gamma", generalist: true });
  const all = [a, b, c];

  it("returns everything with no filters", () => {
    expect(filterInvestors(all, query())).toHaveLength(3);
  });

  it("matches keywords in name, description, focus, location and type", () => {
    expect(filterInvestors(all, query({ q: "CLIMATE" })).map((i) => i.id)).toEqual(["b"]);
    expect(filterInvestors(all, query({ q: "accelerator" })).map((i) => i.id)).toEqual(["b"]);
  });

  it("combines filters with AND, and values within a filter with OR", () => {
    expect(filterInvestors(all, query({ stages: ["seed", "series_b"] })).map((i) => i.id)).toEqual(["a", "b"]);
    expect(filterInvestors(all, query({ stages: ["seed"], region: "Asia" }))).toHaveLength(0);
    expect(filterInvestors(all, query({ sectors: ["AI"], country: "France", type: "VC Fund" })).map((i) => i.id)).toEqual(["a"]);
  });

  it("filters on website and on stage or sector data (generalist alone doesn't count)", () => {
    expect(filterInvestors(all, query({ hasWebsite: true })).map((i) => i.id)).toEqual(["a"]);
    expect(filterInvestors(all, query({ withData: true })).map((i) => i.id)).toEqual(["a", "b"]);
  });
});

describe("sorting", () => {
  const rich = investor({ id: "r", name: "Zeta", stageCodes: "S", sectors: ["AI"], website: "https://z.vc", sourceListCount: 2 });
  const poor = investor({ id: "p", name: "Alpha", investmentCount: 90, fundYear: 2019 });
  const mid = investor({ id: "m", name: "Mu", description: "x", investmentCount: 10, fundYear: 2024 });

  it("scores completeness from the fields the directory holds", () => {
    expect(completeness(rich)).toBe(2 + 2 + 1 + 1);
    expect(completeness(poor)).toBe(0.5);
  });

  it("sorts by each option without changing the input", () => {
    const list = [poor, mid, rich];
    expect(sortInvestors(list, "complete").map((i) => i.id)).toEqual(["r", "m", "p"]);
    expect(sortInvestors(list, "name").map((i) => i.id)).toEqual(["p", "m", "r"]);
    expect(sortInvestors(list, "investments").map((i) => i.id)).toEqual(["p", "m", "r"]);
    expect(sortInvestors(list, "newest").map((i) => i.id)).toEqual(["m", "p", "r"]);
    expect(list.map((i) => i.id)).toEqual(["p", "m", "r"]);
  });
});

describe("paginate", () => {
  const list = Array.from({ length: 50 }, (_, i) => investor({ id: String(i) }));

  it("slices pages of 24 and reports the range", () => {
    expect(paginate(list, 1)).toMatchObject({ total: 50, page: 1, pageCount: 3, from: 1, to: 24 });
    expect(paginate(list, 3)).toMatchObject({ page: 3, from: 49, to: 50 });
  });

  it("shows the last page for a page past the end, and handles no results", () => {
    expect(paginate(list, 9).page).toBe(3);
    expect(paginate([], 4)).toMatchObject({ total: 0, page: 1, pageCount: 1, from: 0, to: 0, items: [] });
  });
});

describe("pageWindow", () => {
  it("shows first, last and neighbours with gaps", () => {
    expect(pageWindow(1, 1)).toEqual([1]);
    expect(pageWindow(1, 3)).toEqual([1, 2, 3]);
    expect(pageWindow(5, 20)).toEqual([1, "gap", 4, 5, 6, "gap", 20]);
    expect(pageWindow(20, 20)).toEqual([1, "gap", 19, 20]);
  });
});

describe("activeFilters", () => {
  it("lists each filter with the query that removes it, back on page 1", () => {
    const q = query({ q: "ai", stages: ["seed", "series_a"], hasWebsite: true, page: 4, sort: "name" });
    const filters = activeFilters(q);
    expect(filters.map((f) => f.label)).toEqual(["“ai”", "Seed", "Series A", "Has a website"]);
    expect(filters[1]?.without).toEqual({ ...q, stages: ["series_a"], page: 1 });
  });

  it("clears every filter but keeps the sort", () => {
    expect(clearedQuery(query({ q: "x", region: "Europe", sort: "newest", page: 3 }))).toEqual(query({ sort: "newest" }));
  });
});

describe("facets", () => {
  const list = [
    investor({ region: "Europe", country: "France", type: "VC Fund" }),
    investor({ region: "Europe", country: "Germany", type: "Accelerator" }),
    investor({ region: "Asia", country: "Germany", type: "VC Fund" }),
    investor({ type: "VC Fund" }),
  ];

  it("lists regions alphabetically and countries and types by count", () => {
    expect(buildFacets(list)).toEqual({
      regions: ["Asia", "Europe"],
      countries: [
        { value: "Germany", count: 2 },
        { value: "France", count: 1 },
      ],
      types: [
        { value: "VC Fund", count: 3 },
        { value: "Accelerator", count: 1 },
      ],
    });
  });

  it("maps countries to their region", () => {
    expect(countryRegionMap(list)).toEqual({ France: "Europe", Germany: "Asia" });
  });
});
