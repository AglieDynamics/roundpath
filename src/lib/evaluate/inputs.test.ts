import { describe, expect, it } from "vitest";
import { blankInputs, evaluationInputsSchema, inputStageFor, withExtractedFigures } from "./inputs";
import { readability, byRole, MAX_TEXT_BYTES, PDF, CSV, XLSX, DOCX } from "./material";
import type { ExtractedFigures } from "./model-output";
import { EX_INPUTS } from "./test-fixtures";
import { calendarMonth, isFounderTier, proAllowanceLeft } from "./tiers";
import { servedModels, summariseUsage, type CallUsage } from "./usage";

describe("round figures", () => {
  it("accepts the example and rejects a multiple without a source", () => {
    expect(evaluationInputsSchema.safeParse(EX_INPUTS).success).toBe(true);
    const noSource = evaluationInputsSchema.safeParse({ ...EX_INPUTS, peerMultipleSource: " " });
    expect(noSource.success).toBe(false);
    expect(noSource.error?.issues[0]?.path).toEqual(["peerMultipleSource"]);
  });

  it("checks plan length, fractions and stages", () => {
    expect(evaluationInputsSchema.safeParse({ ...EX_INPUTS, plan: { ...EX_INPUTS.plan, revenue: [1, 2] } }).success).toBe(false);
    expect(evaluationInputsSchema.safeParse({ ...EX_INPUTS, unit: { ...EX_INPUTS.unit, churn: 3 } }).success).toBe(false);
    expect(evaluationInputsSchema.safeParse({ ...EX_INPUTS, stage: "series_c_plus" }).success).toBe(false);
    expect(inputStageFor("series_c_plus")).toBe("growth");
    expect(inputStageFor("pre_seed")).toBe("pre_seed");
  });

  it("fills blanks with figures read from the material and keeps known values", () => {
    const base = { ...blankInputs({ company: "Acme", stage: "seed", currency: "EUR", roundSize: 2_000_000 }), cash: 50_000 };
    const figures: ExtractedFigures = {
      currency: "USD",
      overlays: ["saas"],
      roundSize: 1_500_000,
      preMoney: 8_000_000,
      cash: 10_000,
      plan: { revenue: [100, 200, null, null, null], grossMargin: [0.7, null, null, null, null], opex: [null, null, null, null, null] },
      arrYear1: 120,
      unit: { arpa: 99, churn: null, cac: 800 },
      peerMultiple: 5,
      peerMultipleSource: "PitchBook, Q3 2026",
    };
    const merged = withExtractedFigures(base, figures);
    expect(merged.roundSize).toBe(2_000_000);
    expect(merged.cash).toBe(50_000);
    expect(merged.preMoney).toBe(8_000_000);
    expect(merged.plan.revenue).toEqual([100, 200, null, null, null]);
    expect(merged.overlays).toEqual(["saas"]);
    expect(merged.currency).toBe("EUR");
    expect(merged.peerMultiple).toBe(5);
    expect(merged.qualitative).toEqual({ general: 3, market: 3, management: 3, sales: 3, purchasing: 3, product: 3, financial: 3 });
  });
});

describe("material", () => {
  const ready = (contentType: string, sizeBytes = 1000) => ({ contentType, sizeBytes, status: "ready" });

  it("reads PDFs and small CSVs, and says why it can't read the rest", () => {
    expect(readability(ready(PDF))).toEqual({ readable: true, kind: "pdf" });
    expect(readability(ready(CSV))).toEqual({ readable: true, kind: "text" });
    expect(readability(ready(CSV, MAX_TEXT_BYTES + 1))).toMatchObject({ readable: false });
    expect(readability(ready(XLSX))).toEqual({ readable: false, reason: "Excel files can’t be read yet. Export the model as PDF or CSV to have it read." });
    expect(readability(ready(DOCX))).toMatchObject({ readable: false });
    expect(readability({ contentType: PDF, sizeBytes: 10, status: "pending" })).toMatchObject({ readable: false });
  });

  it("puts the deck first, then the model, then other documents", () => {
    expect(byRole([{ role: "document" }, { role: "model" }, { role: "deck" }, { role: "unknown" }]).map((f) => f.role)).toEqual([
      "deck",
      "model",
      "document",
      "unknown",
    ]);
  });
});

describe("tiers and usage", () => {
  it("counts the allowance per calendar month in UTC", () => {
    const { start, end } = calendarMonth(new Date("2026-12-31T23:30:00Z"));
    expect(start.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(end.toISOString()).toBe("2027-01-01T00:00:00.000Z");
    expect(proAllowanceLeft(0)).toBe(1);
    expect(proAllowanceLeft(3)).toBe(0);
    expect(isFounderTier("pro")).toBe(true);
    expect(isFounderTier("premium")).toBe(false);
  });

  it("totals tokens per step and names the serving models", () => {
    const call = (step: CallUsage["step"], model: string, input: number): CallUsage => ({
      step,
      model,
      inputTokens: input,
      outputTokens: 10,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 5,
    });
    const calls = [call("claims", "claude-opus-5-5", 1000), call("scoring", "claude-opus-5-5", 200), call("scoring", "claude-opus-4-8", 300)];
    expect(summariseUsage(calls)).toEqual({
      calls: 3,
      input_tokens: 1500,
      output_tokens: 30,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 15,
      claims_input_tokens: 1000,
      claims_output_tokens: 10,
      scoring_input_tokens: 500,
      scoring_output_tokens: 20,
    });
    expect(servedModels(calls, "claude-opus-5-5")).toBe("claude-opus-5-5, claude-opus-4-8");
    expect(servedModels([], "claude-opus-5-5")).toBe("claude-opus-5-5");
  });
});
