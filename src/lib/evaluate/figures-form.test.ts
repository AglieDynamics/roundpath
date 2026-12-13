import { describe, expect, it } from "vitest";
import { applyExtractedFigures, draftToInputs, initialDraft } from "./figures-form";
import { evaluationInputsSchema } from "./inputs";
import type { ExtractedFigures } from "./model-output";

const draft = () => initialDraft({ company: "Acme", stage: "seed", currency: "EUR", roundSize: 1_500_000 });

describe("figures form", () => {
  it("prefills the round size and leaves the rest blank", () => {
    const d = draft();
    expect(d.roundSize).toBe("1,500,000");
    expect(d.revenue).toEqual(["", "", "", "", ""]);
    expect(d.qualitative.market).toBe(3);
  });

  it("reads amounts with k and m, percentages as fractions, and flags text", () => {
    const d = { ...draft(), roundSize: "2.5m", cash: "250k", churn: "3%", revenue: ["985", "3,908", "", "", ""], grossMargin: ["65", "", "", "", ""], peerMultiple: "4.5x", cac: "lots" };
    const { inputs, errors } = draftToInputs(d);
    expect(inputs.roundSize).toBe(2_500_000);
    expect(inputs.cash).toBe(250_000);
    expect(inputs.unit.churn).toBeCloseTo(0.03, 10);
    expect(inputs.plan.revenue).toEqual([985, 3908, null, null, null]);
    expect(inputs.plan.grossMargin[0]).toBeCloseTo(0.65, 10);
    expect(inputs.peerMultiple).toBe(4.5);
    expect(errors).toEqual({ "unit.cac": "Enter a number, like 1,500,000 or 1.5m" });
  });

  it("produces inputs the server schema accepts", () => {
    const { inputs } = draftToInputs({ ...draft(), revenue: ["100", "200", "300", "400", "500"] });
    expect(evaluationInputsSchema.safeParse(inputs).success).toBe(true);
  });

  it("fills only empty fields from the material and reports which", () => {
    const figures: ExtractedFigures = {
      currency: "EUR",
      overlays: ["saas"],
      roundSize: 2_000_000,
      preMoney: 8_000_000,
      cash: null,
      plan: { revenue: [985, null, null, null, null], grossMargin: [0.65, null, null, null, null], opex: [null, null, null, null, null] },
      arrYear1: null,
      unit: { arpa: 99, churn: 0.025, cac: null },
      peerMultiple: 6,
      peerMultipleSource: "PitchBook, Q3 2026",
    };
    const { draft: next, filled } = applyExtractedFigures(draft(), figures);
    expect(next.roundSize).toBe("1,500,000");
    expect(next.preMoney).toBe("8,000,000");
    expect(next.revenue[0]).toBe("985");
    expect(next.grossMargin[0]).toBe("65");
    expect(next.churn).toBe("2.5");
    expect(next.overlays).toEqual(["saas"]);
    expect(filled).toEqual(["preMoney", "plan.revenue.0", "plan.grossMargin.0", "unit.arpa", "unit.churn", "peerMultiple", "peerMultipleSource", "overlays"]);
  });
});
