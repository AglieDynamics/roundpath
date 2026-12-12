import { describe, expect, it } from "vitest";
import { buildMemoDocument, memoFilename, memoTemplate, parseMemo, pdfSafeText } from "./ic-memo";

describe("parseMemo", () => {
  it("reads titles, sections, paragraphs and bullets", () => {
    const body = "# Memo: Acme\n\n## Summary\nFirst line\nsecond line.\n\n- One\n* Two\n\nAfter the list.";
    expect(parseMemo(body)).toEqual([
      { kind: "title", text: "Memo: Acme" },
      { kind: "heading", text: "Summary" },
      { kind: "paragraph", text: "First line second line." },
      { kind: "bullets", items: ["One", "Two"] },
      { kind: "paragraph", text: "After the list." },
    ]);
  });

  it("separates a paragraph from a list that follows without a blank line", () => {
    expect(parseMemo("Intro\n- a\n- b\nOutro")).toEqual([
      { kind: "paragraph", text: "Intro" },
      { kind: "bullets", items: ["a", "b"] },
      { kind: "paragraph", text: "Outro" },
    ]);
  });

  it("handles Windows line endings and empty input", () => {
    expect(parseMemo("## Risks\r\nNone yet")).toEqual([
      { kind: "heading", text: "Risks" },
      { kind: "paragraph", text: "None yet" },
    ]);
    expect(parseMemo("  \n\n")).toEqual([]);
  });
});

describe("memoTemplate", () => {
  it("fills in the deal's facts and parses back into sections", () => {
    const text = memoTemplate({
      companyName: "Acme",
      website: "https://acme.com",
      companyStage: "seed",
      sectors: ["AI"],
      country: "Germany",
      roundSize: 2_000_000,
      currency: "EUR",
    });
    const blocks = parseMemo(text);
    expect(blocks[0]).toEqual({ kind: "title", text: "Investment memo: Acme" });
    expect(blocks).toContainEqual({
      kind: "bullets",
      items: ["Stage: Seed", "Sectors: AI", "Country: Germany", "Round size: €2M", "Website: https://acme.com"],
    });
    expect(blocks.filter((b) => b.kind === "heading").map((b) => (b.kind === "heading" ? b.text : ""))).toEqual([
      "Summary",
      "Company",
      "Market",
      "Team",
      "Traction",
      "Terms",
      "Risks",
      "Recommendation",
    ]);
  });
});

describe("buildMemoDocument", () => {
  const base = {
    companyName: "Acme",
    stage: "ic" as const,
    workspaceName: "North Fund",
    exportedAt: new Date(2026, 11, 12),
    diligence: [
      { label: "Founder call", signedByName: "Ana", signedAt: new Date(2026, 11, 3) },
      { label: "Market check", signedByName: null, signedAt: new Date(2026, 11, 4) },
      { label: "IC memo", signedByName: null, signedAt: null },
    ],
  };

  it("takes the title from the memo and lists the sign-off", () => {
    const doc = buildMemoDocument({ ...base, body: "# Acme at IC\n\nWe propose to invest." });
    expect(doc.title).toBe("Acme at IC");
    expect(doc.subtitle).toBe("North Fund · IC · 12 Dec 2026");
    expect(doc.blocks).toEqual([{ kind: "paragraph", text: "We propose to invest." }]);
    expect(doc.signoff).toEqual([
      { label: "Founder call", status: "Signed by Ana on 3 Dec 2026" },
      { label: "Market check", status: "Signed by a former member on 4 Dec 2026" },
      { label: "IC memo", status: "Not signed" },
    ]);
  });

  it("makes a title when the memo has none", () => {
    expect(buildMemoDocument({ ...base, body: "Short memo." }).title).toBe("Investment memo: Acme");
  });
});

describe("memoFilename", () => {
  it("slugs the company name", () => {
    expect(memoFilename("Café Über GmbH!", "pdf", "2026-12-12")).toBe("cafe-uber-gmbh-ic-memo-2026-12-12.pdf");
    expect(memoFilename("???", "docx", "2026-12-12")).toBe("deal-ic-memo-2026-12-12.docx");
  });
});

describe("pdfSafeText", () => {
  it("keeps Windows-1252 text and replaces the rest", () => {
    expect(pdfSafeText("Café – “quoted” €5M…")).toBe("Café – “quoted” €5M…");
    expect(pdfSafeText("Growth → 3× 🚀")).toBe("Growth ? 3× ?");
  });
});
