import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { describe, expect, it } from "vitest";
import type { CitedClaim } from "@/db/schema/evaluation";
import { DIMENSIONS } from "./engine";
import { intakeOutputSchema, scoringOutputSchema, toExtractedFigures, toScoringResult, type IntakeOutput, type ScoringOutput } from "./model-output";

const CLAIMS: CitedClaim[] = ["C1", "C2", "C3"].map((id, i) => ({
  id,
  dimension: "D1",
  claim: `Claim ${id}`,
  quote: `Quote ${id}`,
  fileId: "f-deck",
  fileName: "deck.pdf",
  page: i + 1,
  status: "sourced",
}));

function scoring(overrides: Partial<ScoringOutput> = {}): ScoringOutput {
  return {
    dimensions: [
      {
        id: "D3",
        confidence: "high",
        strengths: [" Clear bottom-up sizing ", "", "a", "b", "c", "d"],
        subScores: [
          { id: "3.1", score: 4, dataStatus: "present", status: "claimed", evidence: " Bottom-up. ", claimIds: ["C1", "C9", "C1"] },
          { id: "3.5", score: 5, dataStatus: "present", status: "derived", evidence: "Passes", claimIds: [] },
          { id: "9.9", score: 5, dataStatus: "present", status: "claimed", evidence: "Not in the rubric", claimIds: [] },
        ],
      },
    ],
    killSwitches: [
      { id: "K1", result: "pass", evidence: "Consistent", claimIds: ["C2"] },
      { id: "K1", result: "fail", evidence: "Second answer ignored", claimIds: [] },
    ],
    redFlags: [{ text: "Churn not measured", claimIds: ["C3", "C99"] }, { text: "  ", claimIds: [] }],
    claimsToVerify: [
      { claimId: "C2", reason: "Unaudited revenue" },
      { claimId: "C42", reason: "Not in the register" },
    ],
    questions: Array.from({ length: 10 }, (_, i) => ({ priority: "P1" as const, dimension: "D1" as const, question: `Question ${i + 1}` })),
    ...overrides,
  };
}

describe("scoring output", () => {
  it("rejects scores outside 0 to 5", () => {
    const bad = scoring();
    bad.dimensions[0]!.subScores[0]!.score = 7;
    expect(scoringOutputSchema.safeParse(bad).success).toBe(false);
    expect(scoringOutputSchema.safeParse(scoring()).success).toBe(true);
  });

  it("maps the answer onto the rubric and drops what it can't trust", () => {
    const { judgement, redFlags, claimsToVerify, questions } = toScoringResult(scoring(), CLAIMS);
    const d3 = judgement.dimensions.D3;
    expect(d3.subScores.map((s) => s.id)).toEqual(DIMENSIONS.D3.criteria.map((c) => c.id));
    expect(d3.subScores[0]).toEqual({ id: "3.1", score: 4, dataStatus: "present", status: "claimed", evidence: "Bottom-up.", claimIds: ["C1"] });
    // The engine sets 3.5 from the fund-return test.
    expect(d3.subScores.find((s) => s.id === "3.5")!.score).toBeNull();
    // A criterion Claude skipped counts as absent and scores 0.
    expect(d3.subScores.find((s) => s.id === "3.2")).toMatchObject({ score: 0, dataStatus: "absent_expected", evidence: "No score returned." });
    expect(d3.strengths).toEqual(["Clear bottom-up sizing", "a", "b", "c"]);
    // A dimension Claude skipped is low confidence with every criterion absent.
    expect(judgement.dimensions.D1.confidence).toBe("low");
    expect(judgement.dimensions.D1.subScores.every((s) => s.score === 0 && s.dataStatus === "absent_expected")).toBe(true);
    expect(judgement.killSwitches.K1).toEqual({ result: "pass", evidence: "Consistent", claimIds: ["C2"] });
    expect(redFlags).toEqual([{ text: "Churn not measured", claimIds: ["C3"] }]);
    expect(claimsToVerify).toEqual([{ claimId: "C2", reason: "Unaudited revenue" }]);
    expect(questions).toHaveLength(8);
  });
});

function intake(overrides: Partial<IntakeOutput> = {}): IntakeOutput {
  const none = { value: null, claimId: null };
  const years = () => Array.from({ length: 5 }, () => ({ ...none }));
  return {
    currency: "EUR",
    overlays: ["saas", "saas"],
    roundSize: { value: 1_500_000, claimId: "C1" },
    preMoney: { value: 6_000_000, claimId: null },
    cash: { value: -10, claimId: "C2" },
    revenue: [{ value: 985, claimId: "C3" }, { value: 3908, claimId: "C77" }],
    grossMargin: [{ value: 65, claimId: "C3" }, { value: 0.75, claimId: "C3" }, { value: 140, claimId: "C3" }, ...years()],
    opex: years(),
    arrYear1: none,
    arpa: { value: 99, claimId: "C2" },
    churn: { value: 3, claimId: "C2" },
    cac: none,
    peerMultiple: { value: 6, claimId: "C1" },
    peerMultipleSource: null,
    ...overrides,
  };
}

describe("intake", () => {
  it("validates the answer shape", () => {
    expect(intakeOutputSchema.safeParse(intake()).success).toBe(true);
    expect(intakeOutputSchema.safeParse({ ...intake(), currency: "JPY" }).success).toBe(false);
  });

  it("keeps only figures that point at a real claim, in the engine's units", () => {
    const { figures, sources } = toExtractedFigures(intake(), CLAIMS);
    expect(figures.roundSize).toBe(1_500_000);
    expect(figures.preMoney).toBeNull();
    expect(figures.cash).toBeNull();
    expect(figures.plan.revenue).toEqual([985, null, null, null, null]);
    expect(figures.plan.grossMargin).toEqual([0.65, 0.75, null, null, null]);
    expect(figures.unit).toEqual({ arpa: 99, churn: 0.03, cac: null });
    expect(figures.overlays).toEqual(["saas"]);
    expect(sources).toEqual({
      roundSize: "C1",
      "plan.revenue.0": "C3",
      "plan.grossMargin.0": "C3",
      "plan.grossMargin.1": "C3",
      "unit.arpa": "C2",
      "unit.churn": "C2",
    });
  });

  it("never uses a multiple without a named source", () => {
    expect(toExtractedFigures(intake(), CLAIMS).figures.peerMultiple).toBeNull();
    const withSource = toExtractedFigures(intake({ peerMultipleSource: " PitchBook SaaS comps, Q3 2026 " }), CLAIMS);
    expect(withSource.figures.peerMultiple).toBe(6);
    expect(withSource.figures.peerMultipleSource).toBe("PitchBook SaaS comps, Q3 2026");
    expect(withSource.sources.peerMultiple).toBe("C1");
    const absurd = toExtractedFigures(intake({ peerMultiple: { value: 400, claimId: "C1" }, peerMultipleSource: "Deck" }), CLAIMS);
    expect(absurd.figures.peerMultiple).toBeNull();
  });
});

describe("structured output schemas", () => {
  it("convert to strict JSON schemas for the API, with bounds moved into descriptions", () => {
    const scoring = betaZodOutputFormat(scoringOutputSchema).schema as Record<string, unknown>;
    expect(scoring.type).toBe("object");
    expect(scoring.additionalProperties).toBe(false);
    const json = JSON.stringify(scoring);
    expect(json).not.toContain('"maxLength"');
    expect(json).not.toContain('"maximum"');
    const intake = betaZodOutputFormat(intakeOutputSchema).schema as Record<string, unknown>;
    expect(intake.additionalProperties).toBe(false);
    expect(Object.keys(intake.properties as object)).toContain("peerMultipleSource");
  });
});
