import { describe, expect, it } from "vitest";
import {
  DEFAULT_TEMPLATES,
  PLACEHOLDERS,
  placeholdersFor,
  placeholdersIn,
  renderTemplate,
  toBlocks,
  unknownPlaceholders,
  type ReportFigures,
} from "./template";

const figures: ReportFigures = {
  currency: "EUR",
  fund_name: "Northfield I",
  period: "Q4 2026",
  as_of: "2026-12-31",
  nav: 1_250_000.5,
  tvpi: 1.2345,
  irr: 0.1234,
  lp_name: "Ada Capital",
  lp_nav_share: null,
};

describe("placeholders", () => {
  it("documents every placeholder once", () => {
    const names = PLACEHOLDERS.map((p) => p.name);
    expect(new Set(names).size).toBe(names.length);
    for (const p of PLACEHOLDERS) expect(p.description.length).toBeGreaterThan(10);
  });

  it("keeps LP figures out of the letter", () => {
    expect(placeholdersFor("quarterly_letter").some((p) => p.scope === "lp")).toBe(false);
    expect(placeholdersFor("capital_account").some((p) => p.name === "lp_name")).toBe(true);
  });

  it("finds placeholders as written, tolerating spaces", () => {
    expect(placeholdersIn("{{ nav }} and {{nav}} and {{tvpi}} and {{}}")).toEqual(["nav", "tvpi", ""]);
  });

  it("flags unknown placeholders per kind", () => {
    expect(unknownPlaceholders("quarterly_letter", "Hello {{lp_name}}, NAV {{nav}}, {{navv}}")).toEqual(["lp_name", "navv"]);
    expect(unknownPlaceholders("capital_account", "Hello {{lp_name}}, NAV {{nav}}")).toEqual([]);
  });

  it("ships default templates that only use their own placeholders", () => {
    expect(unknownPlaceholders("quarterly_letter", DEFAULT_TEMPLATES.quarterly_letter)).toEqual([]);
    expect(unknownPlaceholders("capital_account", DEFAULT_TEMPLATES.capital_account)).toEqual([]);
  });
});

describe("renderTemplate", () => {
  it("formats money, multiples, percents and dates in the vehicle currency", () => {
    const { text, unknown } = renderTemplate("quarterly_letter", "{{fund_name}} {{period}}: NAV {{nav}}, TVPI {{tvpi}}, IRR {{irr}} as of {{as_of}}", figures);
    expect(unknown).toEqual([]);
    expect(text).toBe("Northfield I Q4 2026: NAV €1,250,000.50, TVPI 1.23×, IRR 12.3% as of 31 Dec 2026");
  });

  it("shows a dash for a figure with no value", () => {
    expect(renderTemplate("capital_account", "Share {{ lp_nav_share }}", figures).text).toBe("Share –");
  });

  it("reports unknown placeholders and leaves them in the text rather than blanking them", () => {
    const { text, unknown } = renderTemplate("quarterly_letter", "Dear {{lp_name}}, {{mystery}}", figures);
    expect(unknown).toEqual(["lp_name", "mystery"]);
    expect(text).toBe("Dear {{lp_name}}, {{mystery}}");
  });
});

describe("toBlocks", () => {
  it("splits headings, bullet lists and paragraphs", () => {
    expect(toBlocks("Dear all,\nwelcome.\n\n## Holdings\n- Acme\n- Beta\nClosing line\n\nBye")).toEqual([
      { kind: "paragraph", text: "Dear all, welcome." },
      { kind: "heading", text: "Holdings" },
      { kind: "bullets", items: ["Acme", "Beta"] },
      { kind: "paragraph", text: "Closing line" },
      { kind: "paragraph", text: "Bye" },
    ]);
  });

  it("handles Windows line endings and blank input", () => {
    expect(toBlocks("a\r\n\r\nb")).toEqual([
      { kind: "paragraph", text: "a" },
      { kind: "paragraph", text: "b" },
    ]);
    expect(toBlocks("  \n\n")).toEqual([]);
  });
});
