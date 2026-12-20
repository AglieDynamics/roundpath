import { describe, expect, it } from "vitest";
import { FIT_WEIGHT, rankListings, scoreListing, type FitListing, type FitThesis } from "./sourcing-score";

const regions = { Germany: "Europe", France: "Europe", Austria: "Europe", Brazil: "Latin America" };

const thesis: FitThesis = {
  stages: ["seed", "series_a"],
  sectors: ["AI", "Fintech"],
  countries: ["Germany", "Austria"],
  currency: "EUR",
  roundMin: 1_000_000,
  roundMax: 5_000_000,
};

const listing: FitListing = { stage: "seed", sectors: ["AI"], country: "Germany", roundSize: 2_000_000, currency: "EUR" };

const points = (t: FitThesis, l: FitListing) =>
  Object.fromEntries(scoreListing(t, l, regions).parts.map((p) => [p.component, p.points]));

describe("scoreListing", () => {
  it("weights stage 35, sector 35, geography 15 and round size 15", () => {
    expect(FIT_WEIGHT).toEqual({ stage: 35, sector: 35, geography: 15, roundSize: 15 });
    const fit = scoreListing(thesis, listing, regions);
    expect(fit.score).toBe(100);
    expect(fit.parts.map((p) => [p.component, p.points, p.max, p.reason])).toEqual([
      ["stage", 35, 35, "Seed"],
      ["sector", 35, 35, "AI"],
      ["geography", 15, 15, "Germany"],
      ["roundSize", 15, 15, "€2M"],
    ]);
  });

  it("gives partial stage points to adjacent stages and none further away", () => {
    expect(points(thesis, { ...listing, stage: "pre_seed" }).stage).toBe(15);
    expect(points(thesis, { ...listing, stage: "series_c_plus" }).stage).toBe(0);
  });

  it("scales sector points with the share of the listing's sectors in the thesis", () => {
    expect(points(thesis, { ...listing, sectors: ["AI", "Consumer"] }).sector).toBe(30);
    expect(points(thesis, { ...listing, sectors: ["AI", "Consumer", "Edtech"] }).sector).toBe(28);
    expect(points(thesis, { ...listing, sectors: ["Consumer"] }).sector).toBe(0);
    expect(points(thesis, { ...listing, sectors: [] }).sector).toBe(10);
  });

  it("gives partial geography points within the same region", () => {
    expect(points(thesis, { ...listing, country: "France" }).geography).toBe(8);
    expect(points(thesis, { ...listing, country: "Brazil" }).geography).toBe(0);
    expect(points(thesis, { ...listing, country: null }).geography).toBe(5);
  });

  it("scores round size within, near and outside the range, and stays neutral across currencies", () => {
    expect(points(thesis, { ...listing, roundSize: 6_000_000 }).roundSize).toBe(8);
    expect(points(thesis, { ...listing, roundSize: 600_000 }).roundSize).toBe(8);
    expect(points(thesis, { ...listing, roundSize: 20_000_000 }).roundSize).toBe(0);
    expect(points(thesis, { ...listing, roundSize: null }).roundSize).toBe(5);
    expect(points(thesis, { ...listing, currency: "USD" }).roundSize).toBe(5);
  });

  it("gives full points to parts the thesis leaves open", () => {
    const open: FitThesis = { stages: [], sectors: [], countries: [], currency: "EUR", roundMin: null, roundMax: null };
    expect(scoreListing(open, { ...listing, country: null, roundSize: null, sectors: [] }, regions).score).toBe(100);
  });

  it("treats a one-sided range as open on the other side", () => {
    expect(points({ ...thesis, roundMin: null, roundMax: 3_000_000 }, { ...listing, roundSize: 100_000 }).roundSize).toBe(15);
    expect(points({ ...thesis, roundMin: 1_000_000, roundMax: null }, { ...listing, roundSize: 90_000_000 }).roundSize).toBe(15);
  });
});

describe("rankListings", () => {
  it("orders by score, then the most recently published", () => {
    const older = { ...listing, name: "Older", publishedAt: new Date("2026-12-01") };
    const newer = { ...listing, name: "Newer", publishedAt: new Date("2026-12-10") };
    const weaker = { ...listing, name: "Weaker", stage: "growth" as const, publishedAt: new Date("2026-12-11") };
    expect(rankListings([weaker, older, newer], thesis, regions).map((r) => r.listing.name)).toEqual(["Newer", "Older", "Weaker"]);
  });
});
