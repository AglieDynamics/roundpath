import { describe, expect, it } from "vitest";
import { accentTextColor, contrastRatio, isFormSlug, newQuestionId, pitchFormSettingsSchema, questionSchema } from "./form-rules";

describe("form slugs", () => {
  it("accepts lowercase words joined by single hyphens", () => {
    expect(isFormSlug("northfield-capital")).toBe(true);
    expect(isFormSlug("ab")).toBe(false);
    expect(isFormSlug("-north")).toBe(false);
    expect(isFormSlug("north--field")).toBe(false);
    expect(isFormSlug("North")).toBe(false);
  });
});

describe("accent colours", () => {
  it("measures contrast like WCAG", () => {
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 0);
    expect(contrastRatio("#0052ff", "#0052ff")).toBe(1);
  });

  it("picks the text colour that reads better", () => {
    expect(accentTextColor("#0052ff")).toBe("#ffffff");
    expect(accentTextColor("#ffd60a")).toBe("#0f172a");
  });
});

describe("questions", () => {
  it("makes ids the schema accepts", () => {
    expect(questionSchema.safeParse({ id: newQuestionId(), label: "Traction so far?", required: true }).success).toBe(true);
  });
});

describe("pitchFormSettingsSchema", () => {
  const valid = {
    slug: " Northfield ",
    title: "Apply to Northfield",
    intro: "",
    accentColor: "#0052FF",
    questions: [],
    active: true,
  };

  it("normalises the slug, intro and colour", () => {
    expect(pitchFormSettingsSchema.parse(valid)).toMatchObject({ slug: "northfield", intro: null, accentColor: "#0052ff" });
    expect(pitchFormSettingsSchema.parse({ ...valid, accentColor: "" }).accentColor).toBeNull();
  });

  it("refuses repeated question ids and bad colours", () => {
    const q = { id: "qabc12345", label: "Traction?", required: false };
    expect(pitchFormSettingsSchema.safeParse({ ...valid, questions: [q, q] }).success).toBe(false);
    expect(pitchFormSettingsSchema.safeParse({ ...valid, accentColor: "blue" }).success).toBe(false);
  });
});
