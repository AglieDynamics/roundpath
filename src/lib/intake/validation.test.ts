import { describe, expect, it } from "vitest";
import { runSubmissionChecks, thesisMisses, type CheckedApplication, type ThesisCriteria } from "./validation";

const app: CheckedApplication = {
  domain: "acme.com",
  founderEmail: "ana@acme.com",
  stage: "seed",
  sectors: ["AI"],
  country: "Germany",
  roundSize: 2_000_000,
  currency: "EUR",
};

const thesis: ThesisCriteria = {
  stages: ["pre_seed", "seed"],
  sectors: ["AI", "Fintech"],
  countries: ["Germany", "France"],
  currency: "EUR",
  roundMin: 500_000,
  roundMax: 3_000_000,
};

const base = {
  app,
  deck: { sizeBytes: 2_400_000 },
  lookup: "resolves" as const,
  earlier: null,
  thesis,
  investorName: "Northfield",
};

describe("runSubmissionChecks", () => {
  it("passes a clean in-thesis application", () => {
    const result = runSubmissionChecks(base);
    expect(result.blockers).toEqual([]);
    expect(result.outOfThesis).toBe(false);
    expect(result.notes).toEqual([]);
    expect(result.checks.every((c) => c.ok)).toBe(true);
    expect(result.checks.map((c) => c.check)).toEqual([
      "required_fields",
      "file_type",
      "domain_resolves",
      "email_domain",
      "duplicate",
      "thesis",
    ]);
  });

  it("stops submissions from a domain that doesn't exist or an email off the domain", () => {
    const result = runSubmissionChecks({ ...base, lookup: "not_found", app: { ...app, founderEmail: "ana@gmail.com" } });
    expect(result.blockers.map((b) => b.field)).toEqual(["website", "founderEmail"]);
    expect(result.blockers[1]?.message).toContain("Northfield");
  });

  it("accepts an application when DNS doesn't answer, but records it", () => {
    const result = runSubmissionChecks({ ...base, lookup: "unknown" });
    expect(result.blockers).toEqual([]);
    expect(result.checks.find((c) => c.check === "domain_resolves")?.ok).toBe(false);
  });

  it("accepts duplicates and out-of-thesis applications with a note for the founder", () => {
    const result = runSubmissionChecks({
      ...base,
      earlier: { submittedAt: new Date(2026, 10, 3) },
      app: { ...app, stage: "series_b" },
    });
    expect(result.blockers).toEqual([]);
    expect(result.outOfThesis).toBe(true);
    expect(result.notes).toHaveLength(2);
    expect(result.notes[0]).toContain("3 Nov 2026");
    expect(result.checks.find((c) => c.check === "duplicate")?.ok).toBe(false);
  });
});

describe("thesisCheck", () => {
  it("says there was nothing to compare without a thesis", () => {
    const result = runSubmissionChecks({ ...base, thesis: null });
    expect(result.checks.find((c) => c.check === "thesis")).toEqual({ check: "thesis", ok: true, message: "No thesis set, so nothing to compare" });
    expect(result.outOfThesis).toBe(false);
  });
});

describe("thesisMisses", () => {
  it("is empty without a thesis", () => {
    expect(thesisMisses(null, { ...app, stage: "growth" })).toEqual([]);
  });

  it("names each miss", () => {
    const misses = thesisMisses(thesis, { ...app, sectors: ["Proptech"], country: "Spain", roundSize: 9_000_000 });
    expect(misses).toHaveLength(3);
    expect(misses[2]).toContain("larger");
  });

  it("doesn't judge rounds in another currency", () => {
    expect(thesisMisses(thesis, { ...app, roundSize: 90_000_000, currency: "USD" })).toEqual([]);
  });
});
