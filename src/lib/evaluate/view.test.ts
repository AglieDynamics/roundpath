import { describe, expect, it } from "vitest";
import type { CitedClaim } from "@/db/schema/evaluation";
import { unreadFileClaims } from "./claims";
import { DEFAULT_FUND_LENS, evaluateRound } from "./engine";
import { evaluationInputsSchema } from "./inputs";
import { EX, EX_INPUTS } from "./test-fixtures";
import { EVALUATION_DISCLAIMER, type EvaluationTier } from "./tiers";
import { toEvaluationView, type EvaluationRow, type ScoreOverrideRow, type StoredScorecard } from "./view";

const CLAIMS: CitedClaim[] = [
  { id: "C1", dimension: "D2", claim: "Year 1 revenue is EUR 985k.", quote: "Revenue Y1 985", fileId: "f-deck", fileName: "deck.pdf", page: 11, status: "sourced" },
  { id: "C2", dimension: "D8", claim: "Consent capture is planned for months 3 to 6.", quote: "consent planned", fileId: "f-deck", fileName: "deck.pdf", page: 8, status: "sourced" },
  ...unreadFileClaims([{ fileId: "f-xlsx", fileName: "model.xlsx", reason: "Excel files can't be read yet." }]),
];

function row(tier: EvaluationTier, scorecard: Partial<StoredScorecard> = {}): EvaluationRow {
  const stored: StoredScorecard = {
    version: 1,
    tier,
    inputs: evaluationInputsSchema.parse(EX_INPUTS),
    inputsOrigin: "founder",
    figureSources: {},
    fundLens: DEFAULT_FUND_LENS,
    judgement: EX,
    unstableDimensions: ["D2"],
    claimsToVerify: [
      { claimId: "C1", reason: "Plan figures are unaudited." },
      { claimId: "C9", reason: "Not in the register." },
    ],
    result: evaluateRound(EX_INPUTS, EX),
    ...scorecard,
  };
  return {
    id: "e-1",
    orderId: "o-1",
    version: 1,
    scorecard: stored,
    claims: CLAIMS,
    redFlags: [{ text: "Personal data held without a consent programme.", claimIds: ["C2"] }],
    questions: [{ priority: "P1", dimension: "D8", question: "Has counsel confirmed the intro model is outside broker rules?" }],
    valuation: null,
    memo: "",
    model: "claude-opus-5-5",
    usage: null,
    createdAt: new Date("2026-12-01T10:00:00Z"),
  };
}

const override = (dimension: string, subScore: string, toScore: number, at: string): ScoreOverrideRow => ({
  dimension,
  subScore,
  fromScore: 2,
  toScore,
  reason: "Cap table and vesting provided in the data room.",
  gate: "G2",
  createdAt: new Date(at),
});

describe("evaluation view", () => {
  it("re-runs the engine on the stored figures and judgement", () => {
    const view = toEvaluationView(row("pro"), []);
    expect(view.grade).toBe("D");
    expect(view.recommendationLabel).toBe("Pass");
    expect(view.score).toBeCloseTo(40.030476, 5);
    expect(view.stageLabel).toBe("Pre-seed");
    expect(view.reviewLabel).toBe("AI only, not reviewed by a person");
    expect(view.disclaimer).toBe(EVALUATION_DISCLAIMER);
    expect(view.topGaps).toHaveLength(3);
  });

  it("resolves claim ids to file and page citations", () => {
    const detail = toEvaluationView(row("pro"), []).detail!;
    expect(detail.redFlags[0]!.citations).toEqual([{ claimId: "C2", fileId: "f-deck", fileName: "deck.pdf", page: 8, label: "deck.pdf, page 8" }]);
    expect(detail.claimsToVerify).toHaveLength(1);
    expect(detail.claimsToVerify[0]!.claim.label).toBe("deck.pdf, page 11");
    expect(detail.questions[0]!.dimensionName).toBe("Regulatory and compliance");
    expect(detail.dimensions.find((d) => d.id === "D2")!.unstable).toBe(true);
    expect(detail.claims.map((c) => c.id)).toEqual(["C1", "C2"]);
  });

  it("lists unread files and says so in the memo", () => {
    const view = toEvaluationView(row("pro"), []);
    expect(view.unread).toEqual([{ id: "N1", fileId: "f-xlsx", fileName: "model.xlsx", reason: "Excel files can't be read yet." }]);
    expect(view.memo.sections.find((s) => s.heading === "Material not read")!.lines).toEqual(["model.xlsx: Excel files can't be read yet."]);
  });

  it("shows only the grade and top gaps for Snapshot", () => {
    const view = toEvaluationView(row("snapshot"), []);
    expect(view.detail).toBeNull();
    expect(view.memo.sections.map((s) => s.heading)).toEqual(["Summary", "Top gaps", "Material not read"]);
    expect(view.memoText.endsWith(EVALUATION_DISCLAIMER)).toBe(true);
  });

  it("writes the full memo for Pro, with the engine's numbers", () => {
    const view = toEvaluationView(row("pro"), []);
    expect(view.memo.title).toBe("IC memo: RoundPath.tech");
    expect(view.memo.sections.map((s) => s.heading)).toEqual([
      "Summary",
      "Scores",
      "Red flags",
      "Kill-switches not passed",
      "Recomputed metrics and bear case",
      "Indicative valuation",
      "Claims to verify",
      "Diligence questions",
      "Material not read",
    ]);
    expect(view.memo.sections[0]!.lines[0]).toBe("Grade D · Pass · 40 out of 100 (weighted 55, less 15 for 3 low-confidence dimensions).");
    expect(view.memoText).toContain("Personal data held without a consent programme. (deck.pdf, page 8)");
    expect(view.memoText).toContain("Multiple source: TEST PARAMETER, not market data.");
  });

  it("applies reviewer overrides in order and lifts the missing-data cap", () => {
    const view = toEvaluationView(row("pro"), [
      override("D5", "5.5", 5, "2026-12-02T10:00:00Z"),
      override("D5", "5.5", 4, "2026-12-01T10:00:00Z"),
      override("D9", "9.1", 5, "2026-12-02T11:00:00Z"),
    ]);
    const d5 = view.detail!.dimensions.find((d) => d.id === "D5")!;
    expect(d5.score).toBeCloseTo(((3 + 3 + 3 + 3 + 5 + 3) / 6) * 20, 6);
    expect(d5.subScores.find((s) => s.id === "5.5")).toMatchObject({ score: 5, countedScore: 5, overridden: true, capped: false });
    expect(view.detail!.overrides.map((o) => o.to)).toEqual([4, 5]);
    expect(view.score).toBeGreaterThan(toEvaluationView(row("pro"), []).score);
    expect(view.memo.sections[0]!.lines).toContain("Includes 2 reviewer score changes.");
  });

  it("cites figures read from the material", () => {
    const view = toEvaluationView(row("pro", { inputsOrigin: "material", figureSources: { "plan.revenue.0": "C1" } }), []);
    const revenue = view.detail!.figures.find((f) => f.label === "Revenue, Year 1")!;
    expect(revenue).toMatchObject({ value: 985, format: "thousands", citation: { label: "deck.pdf, page 11" } });
    expect(view.detail!.figures.find((f) => f.label === "Round size")!.citation).toBeNull();
    expect(view.memo.sections.at(-1)!.heading).toBe("Figures");
  });

  it("says a released Premium report was signed, and a draft that it wasn't", () => {
    const draft = toEvaluationView(row("premium"), []);
    expect(draft.reviewLabel).toBe("AI draft for human review");
    const signed = toEvaluationView(row("premium"), [], { signed: true });
    expect(signed.reviewLabel).toBe("Checked and signed by named reviewers through six gates");
    expect(signed.memo.subtitle).toContain("Checked and signed by named reviewers");
    expect(toEvaluationView(row("pro"), [], { signed: true }).reviewLabel).toBe("AI only, not reviewed by a person");
  });

  it("refuses a scorecard it can't read", () => {
    const broken = { ...row("pro"), scorecard: { version: 2 } };
    expect(() => toEvaluationView(broken, [])).toThrow(/can't read/);
  });
});
