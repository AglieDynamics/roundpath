import { describe, expect, it } from "vitest";
import { computeVehicleMetrics, type MetricPosition } from "@/lib/portfolio/metrics";
import { buildFigures, highlightsText, holdings, reportFilename, reportTitle, topHoldingsText } from "./figures";
import { parsePeriod } from "./periods";
import { renderTemplate, DEFAULT_TEMPLATES } from "./template";

const q4 = parsePeriod("2026-Q4")!;

function position(id: string, companyName: string, cost: number, value: number | null): MetricPosition {
  return {
    id,
    companyName,
    instrument: "equity",
    status: "active",
    currency: "EUR",
    investedOn: "2026-01-15",
    convertedOn: null,
    cost,
    fxRate: 1,
    marks: value == null ? [] : [{ id: `${id}-m`, markedOn: "2026-11-30", value, method: "last_priced_round", fxRate: 1 }],
  };
}

const metrics = computeVehicleMetrics({
  asOf: "2026-12-31",
  positions: [position("p1", "Acme", 100_000, 250_000), position("p2", "Beta", 200_000, null), position("p3", "Acme", 50_000, 50_000)],
  flows: [
    { id: "f1", kind: "investment", status: "settled", amount: 350_000, flowDate: "2026-01-15", positionId: null, note: null },
    { id: "f2", kind: "proceeds", status: "settled", amount: 30_000, flowDate: "2026-11-01", positionId: null, note: null },
  ],
});

const companies = new Map([
  ["p1", { id: "c-acme", name: "Acme" }],
  ["p2", { id: "c-beta", name: "Beta" }],
  ["p3", { id: "c-acme", name: "Acme" }],
]);

describe("holdings", () => {
  it("groups positions by company, largest value first", () => {
    expect(holdings(metrics.navLines, companies)).toEqual([
      { companyId: "c-acme", companyName: "Acme", value: 300_000, cost: 150_000 },
      { companyId: "c-beta", companyName: "Beta", value: 200_000, cost: 200_000 },
    ]);
  });

  it("lists the top holdings with their multiple on cost", () => {
    expect(topHoldingsText(holdings(metrics.navLines, companies), "EUR")).toBe(
      "- Acme: €300,000.00 (2.00× cost)\n- Beta: €200,000.00 (1.00× cost)",
    );
    expect(topHoldingsText([], "EUR")).toBe("No active holdings yet.");
  });
});

describe("highlightsText", () => {
  const names = new Map([
    ["c-acme", "Acme"],
    ["c-beta", "Beta"],
  ]);

  it("takes each company's latest update in the quarter that has highlights", () => {
    const text = highlightsText(
      [
        { companyId: "c-acme", period: "2026-10", highlights: "Closed  a pilot\nwith Siemens" },
        { companyId: "c-acme", period: "2026-11", highlights: "Hit €100k MRR" },
        { companyId: "c-acme", period: "2026-12", highlights: "  " },
        { companyId: "c-beta", period: "2026-09", highlights: "Last quarter" },
        { companyId: "c-other", period: "2026-11", highlights: "Not in this vehicle" },
      ],
      names,
      q4,
    );
    expect(text).toBe("- Acme (Nov 2026): Hit €100k MRR");
  });

  it("says so when nothing was reported", () => {
    expect(highlightsText([], names, q4)).toBe("No founder updates with highlights this quarter.");
  });
});

describe("buildFigures", () => {
  const built = buildFigures({
    vehicle: { name: "Northfield I", currency: "EUR" },
    managerName: "Northfield Capital",
    period: q4,
    asOf: "2026-12-31",
    metrics,
    companies,
    updates: [],
    lps: [
      {
        id: "lp-a",
        name: "Ada",
        commitment: 1_000_000,
        flows: [
          { kind: "capital_call", status: "settled", amount: 100_000, flowDate: "2026-02-01", calledOn: "2026-02-01", dueDate: null },
          { kind: "capital_call", status: "called", amount: 50_000, flowDate: "2026-12-01", calledOn: "2026-12-01", dueDate: "2026-12-20" },
          { kind: "distribution", status: "settled", amount: 10_000, flowDate: "2026-11-15", calledOn: null, dueDate: null },
        ],
      },
      {
        id: "lp-b",
        name: "Bea",
        commitment: 3_000_000,
        flows: [{ kind: "capital_call", status: "settled", amount: 300_000, flowDate: "2026-02-01", calledOn: "2026-02-01", dueDate: null }],
      },
    ],
  });

  it("freezes the vehicle metrics and the LP totals into the letter", () => {
    expect(built.letter).toMatchObject({
      fund_name: "Northfield I",
      period: "Q4 2026",
      nav: 500_000,
      net_paid_in: 350_000,
      proceeds: 30_000,
      total_commitments: 4_000_000,
      total_called: 450_000,
      total_paid_in: 400_000,
      total_unfunded: 3_550_000,
      total_distributed: 10_000,
      period_called: 50_000,
      period_distributed: 10_000,
      holdings_count: 2,
    });
    expect(built.letter.called_pct).toBeCloseTo(0.1125, 10);
    expect(built.letter.tvpi).toBeCloseTo(530_000 / 350_000, 10);
  });

  it("gives each LP a NAV share pro rata to paid-in that adds up to NAV", () => {
    const [a, b] = built.statements;
    expect(a!.figures.lp_nav_share).toBe(125_000);
    expect(b!.figures.lp_nav_share).toBe(375_000);
    expect(a!.figures).toMatchObject({ lp_name: "Ada", lp_called: 150_000, lp_paid_in: 100_000, lp_outstanding: 50_000, lp_distributed: 10_000 });
    expect(a!.figures.lp_tvpi).toBeCloseTo(1.35, 10);
  });

  it("renders the default templates without unknown placeholders", () => {
    expect(renderTemplate("quarterly_letter", DEFAULT_TEMPLATES.quarterly_letter, built.letter).unknown).toEqual([]);
    const statement = renderTemplate("capital_account", DEFAULT_TEMPLATES.capital_account, built.statements[0]!.figures);
    expect(statement.unknown).toEqual([]);
    expect(statement.text).toContain("Dear Ada,");
    expect(statement.text).toContain("€125,000.00");
  });
});

describe("reportTitle", () => {
  it("names letters and statements", () => {
    expect(reportTitle("quarterly_letter", "Fund I", "Q4 2026", null)).toBe("Fund I: Q4 2026 letter");
    expect(reportTitle("capital_account", "Fund I", "Q4 2026", "Ada")).toBe("Fund I: Q4 2026 capital account, Ada");
  });
});

describe("reportFilename", () => {
  it("makes a safe, readable filename", () => {
    expect(reportFilename("Northfield I: Q4 2026 capital account, Zoë & Co")).toBe("northfield-i-q4-2026-capital-account-zoe-co.pdf");
    expect(reportFilename("::")).toBe("report.pdf");
  });
});
