import { describe, expect, it } from "vitest";
import type { EvaluationInputs } from "@/db/schema/evaluation";
import {
  aggregate,
  cappedScore,
  computeFinancials,
  DIMENSION_IDS,
  evaluateRound,
  listGaps,
  qualitativeDiscount,
  reconcileRuns,
  scoreDimension,
  stageWeights,
  topGaps,
  type DimensionJudgement,
} from "./engine";
import { EX, EX_INPUTS, uniformJudgement } from "./test-fixtures";

describe("stage weights", () => {
  it("uses seed weights for pre-seed and normalises to 1", () => {
    const w = stageWeights("pre_seed", ["saas", "marketplace"]);
    expect(w).toEqual({ D1: 0.08, D2: 0.08, D3: 0.18, D4: 0.15, D5: 0.25, D6: 0.08, D7: 0.06, D8: 0.12 });
  });

  it("applies sector shifts before normalising", () => {
    const w = stageWeights("series_a", ["fintech"]);
    expect(w.D8).toBeCloseTo(0.2, 10);
    expect(w.D3).toBeCloseTo(0.1, 10);
    expect(w.D6).toBeCloseTo(0.06, 10);
    expect(Object.values(w).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
  });

  it("ignores sector rules it does not know", () => {
    expect(stageWeights("growth", ["unknown"])).toEqual(stageWeights("growth", []));
  });
});

describe("caps for missing data", () => {
  it("caps absent-but-expected at 2, absent-not-expected at 3, inconsistent at 2", () => {
    expect(cappedScore({ score: 4, dataStatus: "absent_expected" })).toEqual({ value: 2, capped: true });
    expect(cappedScore({ score: 4, dataStatus: "absent_not_expected" })).toEqual({ value: 3, capped: true });
    expect(cappedScore({ score: 5, dataStatus: "inconsistent" })).toEqual({ value: 2, capped: true });
    expect(cappedScore({ score: 1, dataStatus: "absent_not_expected" })).toEqual({ value: 1, capped: true });
    expect(cappedScore({ score: 4, dataStatus: "present" })).toEqual({ value: 4, capped: false });
    expect(cappedScore({ score: null, dataStatus: "present" })).toEqual({ value: 0, capped: false });
  });

  it("counts diversification double at seed", () => {
    const d7: DimensionJudgement = {
      confidence: "high",
      strengths: [],
      subScores: [
        { id: "7.1", score: 1, dataStatus: "present", status: "claimed", evidence: "", claimIds: [] },
        { id: "7.5", score: 4, dataStatus: "present", status: "claimed", evidence: "", claimIds: [] },
      ],
    };
    expect(scoreDimension("D7", d7, "seed", []).score).toBeCloseTo(((1 + 4 * 2) / 3) * 20, 10);
    expect(scoreDimension("D7", d7, "series_a", []).score).toBeCloseTo(((1 + 4) / 2) * 20, 10);
  });
});

describe("the RoundPath.tech example", () => {
  const r = evaluateRound(EX_INPUTS, EX);

  it("recomputes the metrics", () => {
    const m = r.metrics;
    expect(m.ebitda.map((e) => Math.round(e))).toEqual([-609_750, 481_000, 3_509_600, 8_544_040, 12_981_160]);
    expect(m.paybackMonths).toBeCloseTo(11.99689, 4);
    expect(m.burnMultiple).toBeCloseTo(0.35266, 4);
    expect(m.runway).toEqual({ funded: true });
    expect(m.cashTrough).toBeCloseTo(890_250, 2);
    expect(m.lifetimeValue).toBeNull();
    expect(m.ltvToCac).toBeNull();
    expect(m.baseCaseMultiple).toBeCloseTo(14.099456, 5);
  });

  it("builds the bear case", () => {
    const b = r.bearCase!;
    expect(b.ebitda.map((e) => Math.round(e))).toEqual([-801_825, -398_300, 896_720, 3_760_828, 6_206_812]);
    expect(b.runway).toEqual({ funded: true });
    expect(b.cashTrough).toBeCloseTo(299_875, 2);
    expect(b.breakevenYearBase).toBe(2);
    expect(b.breakevenYearBear).toBe(3);
    expect(b.fragile).toBe(false);
  });

  it("runs the fund-return test on the default investor lens", () => {
    const f = r.fundReturn!;
    expect(f.ownershipAtExit).toBeCloseTo(0.064, 10);
    expect(f.requiredExit).toBeCloseTo(78_125_000, 2);
    expect(f.exits.bear).toBeCloseTo(66_091_200, 2);
    expect(f.exits.base).toBeCloseTo(110_152_000, 2);
    expect(f.exits.bull).toBeCloseTo(137_690_000, 2);
    expect(f.passes).toEqual({ bear: false, base: true, bull: true });
  });

  it("values the round three ways with the discount set by the qualitative checks", () => {
    const v = r.valuation!;
    expect(v.discount).toBeCloseTo(0.414285714, 8);
    expect(v.adjustedMultiple).toBeCloseTo(2.342857143, 8);
    expect(v.hurdleRate).toBe(0.5);
    expect(v.peerMethod).toBeCloseTo(9_155_885.714, 2);
    expect(v.vcMethod).toBeCloseTo(7_783_592.428, 2);
    expect(v.dcf).toBeCloseTo(18_749_937.202, 2);
    expect(v.terminalValueShare).toBeCloseTo(0.773635293, 8);
    expect(v.low).toBeCloseTo(7_783_592.428, 2);
    expect(v.mid).toBeCloseTo(9_155_885.714, 2);
    expect(v.high).toBeCloseTo(18_749_937.202, 2);
    expect(v.spread).toBeCloseTo(1.197737184, 8);
    expect(v.askVsMid).toBeNull();
    expect(v.source).toBe("TEST PARAMETER, not market data");
  });

  it("sets the fund-return and return-path sub-scores itself", () => {
    const s35 = r.dimensions.D3.subScores.find((s) => s.id === "3.5")!;
    const s64 = r.dimensions.D6.subScores.find((s) => s.id === "6.4")!;
    expect(s35).toMatchObject({ score: 5, dataStatus: "present", status: "derived" });
    expect(s64).toMatchObject({ score: 5, dataStatus: "present", status: "derived" });
    // The judgement passed in is not changed.
    expect(EX.dimensions.D3.subScores.find((s) => s.id === "3.5")!.score).toBeNull();
  });

  it("tests the engine's kill-switches and keeps the reader's", () => {
    expect(r.killSwitches.K5.result).toBe("pass");
    expect(r.killSwitches.K8.result).toBe("pass");
    expect(r.killSwitches.K6.result).toBe("not_applicable");
    expect(r.killSwitches.K1.result).toBe("pass");
    expect(r.killSwitches.K7.result).toBe("not_applicable");
    expect(r.killSwitches.K3.result).toBe("untested");
  });

  it("aggregates to the original grade and recommendation", () => {
    const a = r.aggregate;
    expect(a.weighted).toBeCloseTo(55.030476, 5);
    expect(a.adjusted).toBeCloseTo(40.030476, 5);
    expect(a.lowConfidenceCount).toBe(3);
    expect(a.cappedShare).toBeCloseTo(0.382978723, 8);
    expect(a.grade).toBe("D");
    expect(a.recommendation).toBe("pass");
    expect(a.notes).toEqual([]);
    const scores = Object.fromEntries(DIMENSION_IDS.map((d) => [d, Number(a.dimensions[d].score.toFixed(3))]));
    expect(scores).toEqual({ D1: 46.667, D2: 62.857, D3: 68, D4: 43.333, D5: 56.667, D6: 46.667, D7: 63.333, D8: 48.571 });
    const capped = Object.fromEntries(DIMENSION_IDS.map((d) => [d, a.dimensions[d].cappedCount]));
    expect(capped).toEqual({ D1: 5, D2: 1, D3: 0, D4: 0, D5: 3, D6: 5, D7: 2, D8: 2 });
  });

  it("never guesses a multiple: no source, no valuation", () => {
    const noSource = evaluateRound({ ...EX_INPUTS, peerMultipleSource: "  " }, EX);
    expect(noSource.valuation).toBeNull();
    expect(noSource.valuationMissing).toBe("no_multiple");
  });

  it("without a multiple, marks the derived criteria missing and leaves K8 untested", () => {
    const r2 = evaluateRound({ ...EX_INPUTS, peerMultiple: null }, EX);
    expect(r2.valuation).toBeNull();
    expect(r2.fundReturn).toBeNull();
    expect(r2.killSwitches.K8.result).toBe("untested");
    expect(r2.dimensions.D3.subScores.find((s) => s.id === "3.5")).toMatchObject({ score: 2, dataStatus: "absent_expected" });
    expect(r2.dimensions.D6.subScores.find((s) => s.id === "6.4")).toMatchObject({ score: 2, dataStatus: "absent_expected" });
    expect(r2.aggregate.adjusted).toBeCloseTo(37.070476, 5);
    expect(r2.aggregate.weighted).toBeCloseTo(52.070476, 5);
    expect(r2.aggregate.grade).toBe("D");
    expect(r2.aggregate.notes).toEqual(["Insufficient information to grade with confidence: 43% of sub-criteria capped for missing data."]);
  });

  it("matches the original at Series A with churn, cash and an ask", () => {
    const r3 = evaluateRound(
      { ...EX_INPUTS, stage: "series_a", unit: { arpa: 99, churn: 0.03, cac: 772 }, cash: 200_000, preMoney: 6_000_000 },
      EX,
    );
    expect(r3.metrics.lifetimeValue).toBeCloseTo(2145, 6);
    expect(r3.metrics.ltvToCac).toBeCloseTo(2.778497, 5);
    expect(r3.metrics.bearLtvToCac).toBeCloseTo(1.481865, 5);
    expect(r3.metrics.cashTrough).toBeCloseTo(1_090_250, 2);
    expect(r3.killSwitches.K6.result).toBe("pass");
    expect(r3.valuation!.vcMethod).toBeCloseTo(14_221_845.295, 2);
    expect(r3.valuation!.dcf).toBeCloseTo(31_271_401.941, 2);
    expect(r3.valuation!.mid).toBeCloseTo(14_221_845.295, 2);
    expect(r3.valuation!.spread).toBeCloseTo(1.555038447, 8);
    expect(r3.valuation!.askVsMid).toBeCloseTo(-0.578113819, 8);
    expect(r3.aggregate.adjusted).toBeCloseTo(38.924762, 5);
    expect(r3.aggregate.weighted).toBeCloseTo(53.924762, 5);
  });
});

describe("financials", () => {
  it("flags a short runway: K5 fails and the bear case is fragile", () => {
    const inputs: EvaluationInputs = {
      ...EX_INPUTS,
      roundSize: 100_000,
      cash: 0,
      plan: { revenue: [100, 200, 300, 400, 500], grossMargin: [0.5, 0.5, 0.5, 0.5, 0.5], opex: [1000, 1000, 1000, 1000, 1000] },
    };
    const r = evaluateRound(inputs, EX);
    expect(r.metrics.runway).toEqual({ funded: false, months: expect.closeTo(100 / (950 / 12), 6) });
    expect(r.killSwitches.K5.result).toBe("fail");
    expect(r.bearCase!.fragile).toBe(true);
  });

  it("leaves K5 untested and skips the bear case without a plan", () => {
    const inputs: EvaluationInputs = {
      ...EX_INPUTS,
      plan: { revenue: [null, null, null, null, null], grossMargin: [null, null, null, null, null], opex: [null, null, null, null, null] },
    };
    const f = computeFinancials(inputs);
    expect(f.metrics.runway).toBeNull();
    expect(f.bearCase).toBeNull();
    expect(f.valuation).toBeNull();
    expect(f.valuationMissing).toBe("no_plan");
    expect(evaluateRound(inputs, EX).killSwitches.K5.result).toBe("untested");
  });

  it("sets the private-company discount from 50% down to 30%", () => {
    expect(qualitativeDiscount({})).toBeCloseTo(0.4, 10);
    const all = (n: number) => Object.fromEntries(["general", "market", "management", "sales", "purchasing", "product", "financial"].map((k) => [k, n]));
    expect(qualitativeDiscount(all(1))).toBeCloseTo(0.5, 10);
    expect(qualitativeDiscount(all(5))).toBeCloseTo(0.3, 10);
    expect(qualitativeDiscount(all(9))).toBeCloseTo(0.3, 10);
  });

  it("uses the investor lens it is given", () => {
    const lens = { cheque: 250_000, entryOwnership: 0.05, targetMultiple: 20, dilutionPerRound: 0.25 };
    const f = computeFinancials(EX_INPUTS, lens);
    expect(f.fundReturn!.ownershipAtExit).toBeCloseTo(0.05 * 0.75 * 0.75, 10);
    expect(f.fundReturn!.requiredExit).toBeCloseTo((250_000 / (0.05 * 0.5625)) * 20, 4);
  });
});

describe("grade and recommendation", () => {
  const strong = uniformJudgement(5, "high");

  it("grades a strong round A and recommends investing", () => {
    const r = evaluateRound(EX_INPUTS, strong);
    expect(r.aggregate.adjusted).toBeCloseTo(100, 10);
    expect(r.aggregate.grade).toBe("A");
    expect(r.aggregate.recommendation).toBe("invest");
  });

  it("forces a Pass when a fraud kill-switch fails", () => {
    const judgement = { ...strong, killSwitches: { K1: { result: "fail" as const, evidence: "Revenue overstated", claimIds: ["C1"] } } };
    const r = evaluateRound(EX_INPUTS, judgement);
    expect(r.aggregate.grade).toBe("D");
    expect(r.aggregate.recommendation).toBe("pass");
    expect(r.aggregate.notes).toContain("K1 failed: forces Pass.");
  });

  it("caps the grade at C when a capping kill-switch fails", () => {
    const judgement = { ...strong, killSwitches: { K2: { result: "fail" as const, evidence: "No licence", claimIds: [] } } };
    const r = evaluateRound(EX_INPUTS, judgement);
    expect(r.aggregate.grade).toBe("C");
    expect(r.aggregate.recommendation).toBe("conditional");
    expect(r.aggregate.notes).toContain("K2 failed: grade capped at C.");
  });

  it("takes 5 points off for each low-confidence dimension", () => {
    const a = aggregate(uniformJudgement(4, "low").dimensions, "seed", [], {});
    expect(a.weighted).toBeCloseTo(80, 10);
    expect(a.adjusted).toBeCloseTo(40, 10);
    expect(a.grade).toBe("D");
  });
});

describe("consistency run", () => {
  it("averages and marks low a dimension whose two runs differ by more than 10 points", () => {
    const first = uniformJudgement(4, "high");
    const second = uniformJudgement(4, "high");
    second.dimensions.D2 = { ...second.dimensions.D2, subScores: second.dimensions.D2.subScores.map((s) => ({ ...s, score: 2 })) };
    const { judgement, unstable } = reconcileRuns(first, second, "seed", []);
    expect(unstable).toEqual(["D2"]);
    expect(judgement.dimensions.D2.confidence).toBe("low");
    expect(judgement.dimensions.D2.subScores.every((s) => s.score === 3)).toBe(true);
    expect(judgement.dimensions.D1).toEqual(first.dimensions.D1);
  });

  it("keeps the first run when the runs agree within 10 points", () => {
    const first = uniformJudgement(4, "medium");
    const second = uniformJudgement(4, "medium");
    second.dimensions.D5.subScores[0] = { ...second.dimensions.D5.subScores[0]!, score: 3 };
    const { unstable, judgement } = reconcileRuns(first, second, "seed", []);
    expect(unstable).toEqual([]);
    expect(judgement.dimensions.D5.subScores[0]!.score).toBe(4);
  });
});

describe("gaps", () => {
  it("lists weak or missing criteria and failed or untested kill-switches", () => {
    const gaps = listGaps(evaluateRound(EX_INPUTS, EX));
    const criteria = gaps.filter((g) => g.kind === "criterion");
    expect(criteria.some((g) => g.kind === "criterion" && g.criterionId === "4.3")).toBe(true);
    expect(criteria.some((g) => g.kind === "criterion" && g.criterionId === "3.4")).toBe(false);
    expect(gaps.filter((g) => g.kind === "kill_switch").map((g) => g.kind === "kill_switch" && g.id)).toEqual(["K2", "K3", "K4", "K9"]);
  });

  it("ranks failed kill-switches first, then the criteria that cost the most points", () => {
    const judgement = { ...EX, killSwitches: { ...EX.killSwitches, K4: { result: "fail" as const, evidence: "Data licence", claimIds: [] } } };
    const top = topGaps(evaluateRound(EX_INPUTS, judgement), 3);
    expect(top[0]).toMatchObject({ kind: "kill_switch", id: "K4", result: "fail" });
    // 5.5 costs 0.25 x 3 x 20 / 6 = 2.5 points, 3.3 costs 0.18 x 3 x 20 / 5 = 2.16 and 4.3
    // costs 0.15 x 4 x 20 / 6 = 2.0 (4.5 counts double for SaaS).
    expect(top.slice(1)).toMatchObject([
      { kind: "criterion", criterionId: "5.5", impact: expect.closeTo(2.5, 10) },
      { kind: "criterion", criterionId: "3.3", impact: expect.closeTo(2.16, 10) },
    ]);
  });
});
