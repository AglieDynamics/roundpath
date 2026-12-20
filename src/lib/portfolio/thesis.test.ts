import { describe, expect, it } from "vitest";
import {
  hasThesisCriteria,
  rangeLabel,
  summariseThesis,
  thesisFormValues,
  thesisInputSchema,
  type Thesis,
  type ThesisInput,
} from "./thesis";

const input = (extra: Partial<ThesisInput> = {}): ThesisInput => ({
  stages: ["seed"],
  sectors: [],
  countries: [],
  currency: "EUR",
  roundMin: "",
  roundMax: "",
  chequeMin: "",
  chequeMax: "",
  weeklyDigest: true,
  ...extra,
});

describe("thesisInputSchema", () => {
  it("parses typed amounts and keeps the lists", () => {
    expect(thesisInputSchema.parse(input({ sectors: ["AI"], roundMin: "1m", roundMax: "5,000,000" }))).toMatchObject({
      stages: ["seed"],
      sectors: ["AI"],
      roundMin: 1_000_000,
      roundMax: 5_000_000,
      chequeMin: null,
    });
  });

  it("needs at least one criterion", () => {
    const result = thesisInputSchema.safeParse(input({ stages: [] }));
    expect(result.success).toBe(false);
    expect(thesisInputSchema.safeParse(input({ stages: [], roundMax: "3m" })).success).toBe(true);
  });

  it("rejects ranges that run backwards and repeated picks", () => {
    expect(thesisInputSchema.safeParse(input({ roundMin: "5m", roundMax: "1m" })).success).toBe(false);
    expect(thesisInputSchema.safeParse(input({ chequeMin: "500k", chequeMax: "100k" })).success).toBe(false);
    expect(thesisInputSchema.safeParse(input({ countries: ["Germany", "Germany"] })).success).toBe(false);
  });
});

const thesis: Thesis = {
  stages: ["seed", "series_a"],
  sectors: ["AI", "Fintech", "Climate & energy", "Consumer", "Edtech", "Proptech"],
  countries: [],
  currency: "EUR",
  roundMin: 1_000_000,
  roundMax: null,
  chequeMin: null,
  chequeMax: null,
  weeklyDigest: true,
};

describe("hasThesisCriteria", () => {
  it("is false without a thesis or with nothing picked", () => {
    expect(hasThesisCriteria(null)).toBe(false);
    expect(hasThesisCriteria({ ...thesis, stages: [], sectors: [], roundMin: null })).toBe(false);
    expect(hasThesisCriteria(thesis)).toBe(true);
  });
});

describe("summariseThesis", () => {
  it("describes each part, shortening long lists", () => {
    expect(summariseThesis(thesis)).toEqual([
      { label: "Stages", value: "Seed, Series A" },
      { label: "Sectors", value: "AI, Fintech, Climate & energy, Consumer and 2 more" },
      { label: "Countries", value: "Anywhere" },
      { label: "Round size", value: "from €1M" },
    ]);
  });

  it("labels open and closed ranges", () => {
    expect(rangeLabel(250_000, 1_000_000, "USD")).toBe("$250K to $1M");
    expect(rangeLabel(null, 500_000, "EUR")).toBe("up to €500K");
    expect(rangeLabel(null, null, "EUR")).toBeNull();
  });
});

describe("thesisFormValues", () => {
  it("round-trips a saved thesis through the form schema", () => {
    expect(thesisInputSchema.parse(thesisFormValues(thesis))).toEqual(thesis);
  });

  it("starts empty with the digest on", () => {
    expect(thesisFormValues(null)).toMatchObject({ stages: [], currency: "EUR", roundMin: "", weeklyDigest: true });
  });
});
