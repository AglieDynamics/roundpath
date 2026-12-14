import { describe, expect, it } from "vitest";
import { computeVehicleMetrics, exposure, metricsOverTime, navLine, xirr, type MetricFlow, type MetricPosition } from "./metrics";

function flow(partial: Partial<MetricFlow> & Pick<MetricFlow, "id" | "kind" | "amount" | "flowDate">): MetricFlow {
  return { status: "settled", positionId: null, note: null, ...partial };
}

function position(partial: Partial<MetricPosition> & Pick<MetricPosition, "id">): MetricPosition {
  return {
    companyName: "Acme",
    instrument: "equity",
    status: "active",
    currency: "EUR",
    investedOn: "2024-01-15",
    convertedOn: null,
    cost: 100_000,
    fxRate: 1,
    marks: [],
    ...partial,
  };
}

describe("xirr", () => {
  it("matches Excel's XIRR example", () => {
    const rate = xirr([
      { date: "2008-01-01", amount: -10_000 },
      { date: "2008-03-01", amount: 2_750 },
      { date: "2008-10-30", amount: 4_250 },
      { date: "2009-02-15", amount: 3_250 },
      { date: "2009-04-01", amount: 2_750 },
    ]);
    expect(rate).not.toBeNull();
    expect(rate!).toBeCloseTo(0.373362535, 6);
  });

  it("annualises on actual/365, so a leap year is a little over one year", () => {
    const rate = xirr([
      { date: "2020-01-01", amount: -1_000 },
      { date: "2021-01-01", amount: 1_100 },
    ]);
    expect(rate!).toBeCloseTo(1.1 ** (365 / 366) - 1, 9);
  });

  it("finds negative rates and total losses close to -100%", () => {
    expect(
      xirr([
        { date: "2020-01-01", amount: -1_000 },
        { date: "2022-01-01", amount: 500 },
      ])!,
    ).toBeCloseTo(0.5 ** (365 / 731) - 1, 8);
    const nearTotalLoss = xirr([
      { date: "2020-01-01", amount: -1_000 },
      { date: "2021-01-01", amount: 1 },
    ]);
    expect(nearTotalLoss!).toBeLessThan(-0.99);
  });

  it("handles flows given out of date order", () => {
    const ordered = xirr([
      { date: "2020-01-01", amount: -100 },
      { date: "2021-06-30", amount: 50 },
      { date: "2023-01-01", amount: 120 },
    ]);
    const shuffled = xirr([
      { date: "2023-01-01", amount: 120 },
      { date: "2020-01-01", amount: -100 },
      { date: "2021-06-30", amount: 50 },
    ]);
    expect(shuffled).toBeCloseTo(ordered!, 12);
  });

  it("is null when the rate is undefined", () => {
    expect(xirr([])).toBeNull();
    expect(xirr([{ date: "2020-01-01", amount: -100 }])).toBeNull();
    expect(
      xirr([
        { date: "2020-01-01", amount: -100 },
        { date: "2021-01-01", amount: -5 },
      ]),
    ).toBeNull();
    expect(
      xirr([
        { date: "2020-01-01", amount: -100 },
        { date: "2020-01-01", amount: 150 },
      ]),
    ).toBeNull();
    expect(
      xirr([
        { date: "2020-01-01", amount: 0 },
        { date: "2021-01-01", amount: 0 },
      ]),
    ).toBeNull();
  });

  it("is null beyond the solvable range instead of returning a wrong number", () => {
    expect(
      xirr([
        { date: "2020-01-01", amount: -1 },
        { date: "2020-01-02", amount: 1_000_000 },
      ]),
    ).toBeNull();
  });

  it("returns zero when the money comes back unchanged", () => {
    expect(
      xirr([
        { date: "2020-01-01", amount: -100 },
        { date: "2023-05-01", amount: 100 },
      ])!,
    ).toBeCloseTo(0, 10);
  });
});

describe("navLine", () => {
  it("holds a position at cost until it has a mark", () => {
    const line = navLine(position({ id: "p1", cost: 200, fxRate: 1.1, currency: "USD" }), "2024-06-30");
    expect(line).toMatchObject({ basis: "cost", localValue: 200, value: 220, cost: 220 });
  });

  it("uses the latest mark on or before the date, converted at the mark's own rate", () => {
    const p = position({
      id: "p1",
      currency: "USD",
      fxRate: 0.9,
      marks: [
        { id: "m1", markedOn: "2024-03-31", value: 300, method: "last_priced_round", fxRate: 0.92 },
        { id: "m2", markedOn: "2024-09-30", value: 500, method: "revenue_multiple", fxRate: 0.95 },
      ],
    });
    expect(navLine(p, "2024-06-30")).toMatchObject({ basis: "mark", localValue: 300, value: 276 });
    expect(navLine(p, "2024-12-31")).toMatchObject({ basis: "mark", localValue: 500, value: 475 });
  });

  it("lets the mark recorded last win on the same date", () => {
    const p = position({
      id: "p1",
      marks: [
        { id: "m1", markedOn: "2024-03-31", value: 300, method: "other", fxRate: 1 },
        { id: "m2", markedOn: "2024-03-31", value: 280, method: "other", fxRate: 1 },
      ],
    });
    expect(navLine(p, "2024-12-31")?.mark?.id).toBe("m2");
  });

  it("is null before the position was bought, and zero after it converted", () => {
    const safe = position({ id: "p1", instrument: "safe", status: "converted", convertedOn: "2024-06-01" });
    expect(navLine(safe, "2024-01-01")).toBeNull();
    expect(navLine(safe, "2024-03-31")).toMatchObject({ basis: "cost", value: 100_000 });
    expect(navLine(safe, "2024-06-30")).toMatchObject({ basis: "converted", value: 0 });
  });
});

describe("computeVehicleMetrics", () => {
  const positions: MetricPosition[] = [
    position({
      id: "a",
      companyName: "Acme",
      cost: 1_000_000,
      investedOn: "2022-01-01",
      marks: [{ id: "ma", markedOn: "2024-12-31", value: 2_500_000, method: "last_priced_round", fxRate: 1 }],
    }),
    position({
      id: "b",
      companyName: "Beta",
      cost: 500_000,
      investedOn: "2022-07-01",
      status: "exited",
      marks: [{ id: "mb", markedOn: "2024-06-30", value: 0, method: "exited", fxRate: 1 }],
    }),
  ];
  const flows: MetricFlow[] = [
    flow({ id: "f1", kind: "investment", amount: 1_000_000, flowDate: "2022-01-01", positionId: "a" }),
    flow({ id: "f2", kind: "investment", amount: 500_000, flowDate: "2022-07-01", positionId: "b" }),
    flow({ id: "f3", kind: "proceeds", amount: 900_000, flowDate: "2024-06-30", positionId: "b" }),
    flow({ id: "f4", kind: "management_fee", amount: 60_000, flowDate: "2023-01-01" }),
    flow({ id: "f5", kind: "expense", amount: 15_000, flowDate: "2023-06-30" }),
    flow({ id: "f6", kind: "capital_call", amount: 2_000_000, flowDate: "2022-01-01" }),
    flow({ id: "f7", kind: "management_fee", amount: 30_000, flowDate: "2025-03-01" }),
    flow({ id: "f8", kind: "expense", amount: 5_000, flowDate: "2024-12-01", status: "scheduled" }),
  ];
  const metrics = computeVehicleMetrics({ asOf: "2024-12-31", flows, positions });

  it("splits included flows by kind and explains every exclusion", () => {
    expect(metrics.flows.investments.map((f) => f.id)).toEqual(["f1", "f2"]);
    expect(metrics.flows.proceeds.map((f) => f.id)).toEqual(["f3"]);
    expect(metrics.flows.fees.map((f) => f.id)).toEqual(["f4"]);
    expect(metrics.flows.expenses.map((f) => f.id)).toEqual(["f5"]);
    expect(metrics.excluded.map((e) => [e.flow.id, e.reason])).toEqual([
      ["f6", "lp_level"],
      ["f8", "not_settled"],
      ["f7", "after_as_of"],
    ]);
  });

  it("computes NAV from marks, with exits at zero", () => {
    expect(metrics.nav).toBe(2_500_000);
    expect(metrics.navLines.map((l) => [l.positionId, l.value])).toEqual([
      ["a", 2_500_000],
      ["b", 0],
    ]);
  });

  it("computes gross multiples from investments and proceeds", () => {
    expect(metrics.gross.paidIn).toBe(1_500_000);
    expect(metrics.gross.distributed).toBe(900_000);
    expect(metrics.gross.tvpi).toBeCloseTo(3_400_000 / 1_500_000, 12);
    expect(metrics.gross.dpi).toBeCloseTo(0.6, 12);
    expect(metrics.gross.rvpi).toBeCloseTo(2_500_000 / 1_500_000, 12);
  });

  it("computes net multiples after fees and expenses", () => {
    expect(metrics.net.paidIn).toBe(1_575_000);
    expect(metrics.net.tvpi).toBeCloseTo(3_400_000 / 1_575_000, 12);
    expect(metrics.net.tvpi!).toBeLessThan(metrics.gross.tvpi!);
  });

  it("solves IRR over the exact flows plus NAV on the as-of date", () => {
    expect(metrics.gross.irrFlows.map((f) => [f.date, f.amount])).toEqual([
      ["2022-01-01", -1_000_000],
      ["2022-07-01", -500_000],
      ["2024-06-30", 900_000],
      ["2024-12-31", 2_500_000],
    ]);
    expect(metrics.gross.irr).toBeCloseTo(xirr(metrics.gross.irrFlows.map((f) => ({ date: f.date, amount: f.amount })))!, 12);
    expect(metrics.net.irr!).toBeLessThan(metrics.gross.irr!);
    expect(metrics.shortHistory).toBe(false);
  });

  it("leaves IRR blank while nothing came back and every holding is at cost", () => {
    const atCost = computeVehicleMetrics({
      asOf: "2024-12-31",
      flows: [flow({ id: "f", kind: "investment", amount: 500_000, flowDate: "2024-03-15" })],
      positions: [position({ id: "p", cost: 500_000, investedOn: "2024-03-15" })],
    });
    expect(atCost.gross.tvpi).toBe(1);
    expect(atCost.gross.irr).toBeNull();
    expect(atCost.net.irr).toBeNull();
  });

  it("returns null multiples without paid-in capital", () => {
    const empty = computeVehicleMetrics({ asOf: "2024-12-31", flows: [], positions: [] });
    expect(empty.gross).toMatchObject({ paidIn: 0, tvpi: null, dpi: null, rvpi: null, irr: null });
    expect(empty.shortHistory).toBe(false);
  });

  it("flags IRR over less than a year", () => {
    const young = computeVehicleMetrics({
      asOf: "2024-12-31",
      flows: [flow({ id: "f", kind: "investment", amount: 100, flowDate: "2024-06-30" })],
      positions: [position({ id: "p", cost: 100, investedOn: "2024-06-30" })],
    });
    expect(young.shortHistory).toBe(true);
  });
});

describe("metricsOverTime", () => {
  it("returns quarter ends from the first activity, then the as-of date", () => {
    const points = metricsOverTime(
      {
        asOf: "2024-11-15",
        flows: [flow({ id: "f", kind: "investment", amount: 100, flowDate: "2024-02-10", positionId: "p" })],
        positions: [
          position({
            id: "p",
            cost: 100,
            investedOn: "2024-02-10",
            marks: [{ id: "m", markedOn: "2024-08-01", value: 150, method: "last_priced_round", fxRate: 1 }],
          }),
        ],
      },
      "Today",
    );
    expect(points.map((p) => p.label)).toEqual(["Q1 2024", "Q2 2024", "Q3 2024", "Today"]);
    expect(points.map((p) => p.grossTvpi)).toEqual([1, 1, 1.5, 1.5]);
  });

  it("is empty before anything happened", () => {
    expect(metricsOverTime({ asOf: "2024-01-01", flows: [], positions: [] }, "Today")).toEqual([]);
  });
});

describe("exposure", () => {
  it("groups active holdings by a key and sorts by value", () => {
    const metrics = computeVehicleMetrics({
      asOf: "2024-12-31",
      flows: [],
      positions: [
        position({
          id: "a",
          companyName: "Acme",
          cost: 100,
          marks: [{ id: "m", markedOn: "2024-01-31", value: 300, method: "other", fxRate: 1 }],
        }),
        position({ id: "b", companyName: "Beta", cost: 50 }),
        position({ id: "c", companyName: "Gone", cost: 80, status: "written_off" }),
        position({ id: "d", companyName: "Acme", cost: 20, status: "converted", convertedOn: "2024-02-01" }),
      ],
    });
    const rows = exposure(metrics.navLines, (l) => ({ key: l.companyName, label: l.companyName }));
    expect(rows).toEqual([
      { key: "Acme", label: "Acme", cost: 100, value: 300, positions: 1 },
      { key: "Beta", label: "Beta", cost: 50, value: 50, positions: 1 },
    ]);
  });
});
