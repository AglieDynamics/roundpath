import { describe, expect, it } from "vitest";
import {
  GATE_CAP,
  chequeFeature,
  chequeGate,
  evidenceConfidence,
  founderInterest,
  readFitBreakdown,
  scoreApplicationFit,
  sectorFeature,
  stageFeature,
  stageGate,
  type FitApplication,
  type FitEvidence,
  type FitThesis,
} from "./fit-score";

const thesis: FitThesis = {
  stages: ["seed"],
  sectors: ["AI", "Fintech"],
  countries: ["Germany"],
  currency: "EUR",
  roundMin: 1_000_000,
  roundMax: 3_000_000,
  chequeMin: 200_000,
  chequeMax: 600_000,
  canLead: true,
};

const app: FitApplication = { stage: "seed", sectors: ["AI"], country: "Germany", roundSize: 2_000_000, currency: "EUR" };

const verified: FitEvidence = { deckVerified: true, domainResolves: true, emailOnDomain: true, optionalQuestions: 2, optionalAnswered: 2 };
const regions = { Germany: "Europe", France: "Europe", Brazil: "Latin America & Caribbean" };

describe("scoreApplicationFit", () => {
  it("scores a perfect, verified fit 100", () => {
    const result = scoreApplicationFit(thesis, app, verified, regions);
    expect(result.fit).toBe(100);
    expect(result.confidence.value).toBe(1);
    expect(result.score).toBe(100);
    expect(readFitBreakdown(result)).toEqual(result);
  });

  it("discounts unverified applications but keeps at least 60% of the fit", () => {
    const none: FitEvidence = { deckVerified: false, domainResolves: false, emailOnDomain: false, optionalQuestions: 2, optionalAnswered: 0 };
    const result = scoreApplicationFit(thesis, app, none, regions);
    expect(result.confidence.value).toBe(0);
    expect(result.score).toBe(60);
  });

  it("caps an application that fails a gate, without rejecting it", () => {
    const result = scoreApplicationFit(thesis, { ...app, stage: "growth" }, verified, regions);
    expect(result.gates.find((g) => g.gate === "stage")?.passed).toBe(false);
    expect(result.score).toBeLessThanOrEqual(GATE_CAP);
    expect(result.score).toBeGreaterThan(0);
  });

  it("treats every feature as open without a thesis", () => {
    const result = scoreApplicationFit(null, app, verified, regions);
    expect(result.thesisSet).toBe(false);
    expect(result.fit).toBe(100);
    expect(result.score).toBe(96);
  });

  it("gives partial geography credit within the same region", () => {
    const result = scoreApplicationFit(thesis, { ...app, country: "France" }, verified, regions);
    expect(result.features.find((f) => f.feature === "geography")?.points).toBe(8);
  });
});

describe("gates", () => {
  it("lets adjacent stages through the stage gate", () => {
    expect(stageGate(thesis, { ...app, stage: "series_a" }).passed).toBe(true);
    expect(stageGate(thesis, { ...app, stage: "series_c_plus" }).passed).toBe(false);
  });

  it("fails the cheque gate when the band is nowhere near the round", () => {
    expect(chequeGate({ ...thesis, chequeMin: 5_000_000, chequeMax: null }, app).passed).toBe(false);
    expect(chequeGate({ ...thesis, chequeMin: null, chequeMax: 10_000 }, app).passed).toBe(false);
    expect(chequeGate(thesis, { ...app, currency: "USD" }).passed).toBe(true);
  });
});

describe("features", () => {
  it("scores adjacent stages partly", () => {
    expect(stageFeature(thesis, { ...app, stage: "pre_seed" }).points).toBe(12);
  });

  it("scales sector points with the share of sectors that fit", () => {
    expect(sectorFeature(thesis, { ...app, sectors: ["AI", "Consumer"] }).points).toBe(25);
    expect(sectorFeature(thesis, { ...app, sectors: ["Consumer"] }).points).toBe(0);
  });

  it("gives half the cheque points when currencies differ", () => {
    expect(chequeFeature(thesis, { ...app, currency: "USD" }).points).toBe(5);
  });
});

describe("evidence and mutual interest", () => {
  it("gives half the domain weight when DNS didn't answer", () => {
    const c = evidenceConfidence({ ...verified, domainResolves: null });
    expect(c.value).toBe(0.875);
  });

  it("counts answers in full when the form has no optional questions", () => {
    expect(evidenceConfidence({ ...verified, optionalQuestions: 0, optionalAnswered: 0 }).value).toBe(1);
  });

  it("lowers founder interest for investors that can't lead or write small cheques", () => {
    expect(founderInterest(thesis, app).factor).toBe(1);
    expect(founderInterest({ ...thesis, canLead: false, chequeMax: 50_000 }, app).factor).toBe(0.828);
  });
});

describe("readFitBreakdown", () => {
  it("rejects shapes it doesn't know", () => {
    expect(readFitBreakdown({ version: 2 })).toBeNull();
    expect(readFitBreakdown(null)).toBeNull();
  });
});
