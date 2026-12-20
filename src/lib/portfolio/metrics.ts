/**
 * Fund metrics for one vehicle, from its cash flow ledger and position marks. Pure and
 * clock-free (the caller passes `asOf`), so it runs anywhere and is fully tested.
 *
 * Method (stated on the Fund page):
 * - Ledger flows count when settled and dated on or before the as-of date. LP capital calls
 *   and distributions are LP-level records and stay out of these vehicle metrics.
 * - Net asset value (NAV): for each position held on the as-of date, its latest mark on or
 *   before that date (value × the mark's FX rate), or its cost when it has no mark yet.
 *   A converted SAFE or note is worth nothing after conversion: its equity position carries
 *   the value. Exits and write-offs append a zero mark, so they drop out of NAV.
 * - Gross: paid-in = investments; distributed = proceeds.
 * - Net: paid-in = investments + management fees + fund expenses; distributed = proceeds.
 *   Net is after fees and expenses and before carried interest.
 * - TVPI = (distributed + NAV) ÷ paid-in; DPI = distributed ÷ paid-in; RVPI = NAV ÷ paid-in.
 * - IRR: XIRR (actual/365) over the dated flows, with NAV as a final inflow on the as-of date.
 */
import { CASH_FLOW_KIND_LABEL, type CashFlowKind, type CashFlowStatus } from "./cash-flows-rules";
import { roundAmount, toVehicleCurrency } from "./fx";
import { daysBetween, quarterEndsBefore, quarterLabel } from "./metrics-calendar";
import { markInForce, type Instrument, type MarkMethod, type PositionStatus } from "./positions-rules";

// ---------- XIRR ----------

export type DatedAmount = { date: string; amount: number };

const DAYS_PER_YEAR = 365;
/** Rates probed for a sign change of NPV, from −99.9% to +100,000% a year. */
const RATE_GRID = [-0.999, -0.99, -0.95, -0.9, -0.75, -0.5, -0.25, -0.1, 0, 0.1, 0.25, 0.5, 1, 2, 5, 10, 25, 100, 1000];
const MAX_ITERATIONS = 200;

/**
 * Annualised internal rate of return for irregular dated cash flows (Excel's XIRR, actual/365).
 * Null when it is undefined: no outflow, no inflow, all flows on one day, or no rate between
 * −99.9% and +100,000% sets NPV to zero. Brackets a root on a fixed grid, then refines it with
 * Newton steps kept inside the bracket (bisection when a step would leave it). Where several
 * rates fit, the one closest to zero is returned.
 */
export function xirr(flows: readonly DatedAmount[]): number | null {
  const valid = flows.filter((f) => Number.isFinite(f.amount) && f.amount !== 0);
  if (!valid.some((f) => f.amount > 0) || !valid.some((f) => f.amount < 0)) return null;

  const first = valid.reduce((min, f) => (f.date < min ? f.date : min), valid[0]!.date);
  const points: { years: number; amount: number }[] = [];
  for (const f of valid) {
    const days = daysBetween(first, f.date);
    if (days == null) return null;
    points.push({ years: days / DAYS_PER_YEAR, amount: f.amount });
  }
  if (points.every((p) => p.years === 0)) return null;

  const npv = (rate: number) => points.reduce((sum, p) => sum + p.amount / (1 + rate) ** p.years, 0);
  const slope = (rate: number) => points.reduce((sum, p) => sum - (p.years * p.amount) / (1 + rate) ** (p.years + 1), 0);
  const scale = Math.max(...points.map((p) => Math.abs(p.amount)));
  const tolerance = scale * 1e-10;

  let bracket: { lo: number; hi: number; fLo: number } | null = null;
  let previous = { rate: RATE_GRID[0]!, value: npv(RATE_GRID[0]!) };
  for (const rate of RATE_GRID) {
    const value = npv(rate);
    if (value === 0) return rate;
    if (rate !== previous.rate && Math.sign(value) !== Math.sign(previous.value)) {
      const candidate = { lo: previous.rate, hi: rate, fLo: previous.value };
      const distance = (b: { lo: number; hi: number }) => Math.min(Math.abs(b.lo), Math.abs(b.hi));
      if (!bracket || distance(candidate) < distance(bracket)) bracket = candidate;
    }
    previous = { rate, value };
  }
  if (!bracket) return null;

  let { lo, hi, fLo } = bracket;
  let rate = (lo + hi) / 2;
  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const value = npv(rate);
    if (Math.abs(value) <= tolerance) return rate;
    if (Math.sign(value) === Math.sign(fLo)) {
      lo = rate;
      fLo = value;
    } else {
      hi = rate;
    }
    const step = rate - value / slope(rate);
    const next = Number.isFinite(step) && step > lo && step < hi ? step : (lo + hi) / 2;
    if (Math.abs(next - rate) < 1e-13) return next;
    rate = next;
  }
  return hi - lo < 1e-9 ? (lo + hi) / 2 : null;
}

// ---------- vehicle metrics ----------

export type MetricFlow = {
  id: string;
  kind: CashFlowKind;
  status: CashFlowStatus;
  /** Positive amount in the vehicle currency; direction comes from the kind. */
  amount: number;
  flowDate: string;
  positionId: string | null;
  note: string | null;
};

export type MetricMark = { id: string; markedOn: string; value: number; method: MarkMethod; fxRate: number };

export type MetricPosition = {
  id: string;
  companyName: string;
  instrument: Instrument;
  status: PositionStatus;
  currency: string;
  investedOn: string;
  convertedOn: string | null;
  /** In the position currency. */
  cost: number;
  /** Position currency → vehicle currency, for the cost. */
  fxRate: number;
  /** In the order they were recorded. */
  marks: MetricMark[];
};

export type VehicleMetricsInput = {
  /** YYYY-MM-DD: flows after it and marks after it are ignored. */
  asOf: string;
  flows: MetricFlow[];
  positions: MetricPosition[];
};

export type NavBasis = "mark" | "cost" | "converted";

/** One position's contribution to NAV, with the exact mark (or cost) behind it. */
export type NavLine = {
  positionId: string;
  companyName: string;
  instrument: Instrument;
  status: PositionStatus;
  currency: string;
  basis: NavBasis;
  mark: MetricMark | null;
  /** Value in the position currency. */
  localValue: number;
  fxRate: number;
  /** Value in the vehicle currency. */
  value: number;
  /** Cost in the vehicle currency. */
  cost: number;
};

export type ExclusionReason = "lp_level" | "not_settled" | "after_as_of";
export type ExcludedFlow = { flow: MetricFlow; reason: ExclusionReason };

export type IrrFlow = { date: string; amount: number; label: string; flowId: string | null };

export type MetricSet = {
  paidIn: number;
  distributed: number;
  nav: number;
  tvpi: number | null;
  dpi: number | null;
  rvpi: number | null;
  irr: number | null;
  /** The dated flows the IRR was solved over, NAV last. */
  irrFlows: IrrFlow[];
};

export type VehicleMetrics = {
  asOf: string;
  nav: number;
  navLines: NavLine[];
  flows: { investments: MetricFlow[]; proceeds: MetricFlow[]; fees: MetricFlow[]; expenses: MetricFlow[] };
  excluded: ExcludedFlow[];
  gross: MetricSet;
  net: MetricSet;
  /** First flow less than a year before the as-of date: IRR is annualised over a short span. */
  shortHistory: boolean;
};

export const NAV_LABEL = "Net asset value";

function exclusionReason(flow: MetricFlow, asOf: string): ExclusionReason | null {
  if (flow.kind === "capital_call" || flow.kind === "distribution") return "lp_level";
  if (flow.status !== "settled") return "not_settled";
  if (flow.flowDate > asOf) return "after_as_of";
  return null;
}

/** A position's NAV line on `asOf`, or null when it wasn't held yet. */
export function navLine(position: MetricPosition, asOf: string): NavLine | null {
  if (position.investedOn > asOf) return null;
  const base = {
    positionId: position.id,
    companyName: position.companyName,
    instrument: position.instrument,
    status: position.status,
    currency: position.currency,
    cost: toVehicleCurrency(position.cost, position.fxRate),
  };
  const converted = position.status === "converted" && (position.convertedOn == null || position.convertedOn <= asOf);
  if (converted) return { ...base, basis: "converted", mark: null, localValue: 0, fxRate: position.fxRate, value: 0 };
  const mark = markInForce(position.marks, asOf);
  if (mark) {
    return {
      ...base,
      basis: "mark",
      mark,
      localValue: mark.value,
      fxRate: mark.fxRate,
      value: toVehicleCurrency(mark.value, mark.fxRate),
    };
  }
  return { ...base, basis: "cost", mark: null, localValue: position.cost, fxRate: position.fxRate, value: base.cost };
}

function sum(values: readonly number[]): number {
  return roundAmount(values.reduce((a, b) => a + b, 0));
}

function ratio(numerator: number, denominator: number): number | null {
  return denominator > 0 ? numerator / denominator : null;
}

function irrFlow(flow: MetricFlow, sign: 1 | -1): IrrFlow {
  return { date: flow.flowDate, amount: sign * flow.amount, label: CASH_FLOW_KIND_LABEL[flow.kind], flowId: flow.id };
}

/**
 * `valued` is false while nothing has come back and every holding sits at cost: the only
 * "return" would be cost handed back as NAV, so the IRR stays blank instead of reading 0%.
 */
function metricSet(paidIn: number, distributed: number, nav: number, irrFlows: IrrFlow[], valued: boolean): MetricSet {
  return {
    paidIn,
    distributed,
    nav,
    tvpi: ratio(distributed + nav, paidIn),
    dpi: ratio(distributed, paidIn),
    rvpi: ratio(nav, paidIn),
    irr: valued ? xirr(irrFlows) : null,
    irrFlows,
  };
}

const byFlowDate = (a: MetricFlow, b: MetricFlow) => (a.flowDate < b.flowDate ? -1 : a.flowDate > b.flowDate ? 1 : 0);

export function computeVehicleMetrics(input: VehicleMetricsInput): VehicleMetrics {
  const { asOf } = input;
  const flows: VehicleMetrics["flows"] = { investments: [], proceeds: [], fees: [], expenses: [] };
  const excluded: ExcludedFlow[] = [];
  for (const flow of [...input.flows].sort(byFlowDate)) {
    const reason = exclusionReason(flow, asOf);
    if (reason) {
      excluded.push({ flow, reason });
      continue;
    }
    if (flow.kind === "investment") flows.investments.push(flow);
    else if (flow.kind === "proceeds") flows.proceeds.push(flow);
    else if (flow.kind === "management_fee") flows.fees.push(flow);
    else flows.expenses.push(flow);
  }

  const navLines = input.positions.flatMap((p) => navLine(p, asOf) ?? []);
  const nav = sum(navLines.map((l) => l.value));
  const invested = sum(flows.investments.map((f) => f.amount));
  const distributed = sum(flows.proceeds.map((f) => f.amount));
  const costs = sum([...flows.fees, ...flows.expenses].map((f) => f.amount));
  const navFlow: IrrFlow[] = nav > 0 ? [{ date: asOf, amount: nav, label: NAV_LABEL, flowId: null }] : [];
  const valued = distributed > 0 || navLines.some((l) => l.basis === "mark");

  const grossFlows = [...flows.investments.map((f) => irrFlow(f, -1)), ...flows.proceeds.map((f) => irrFlow(f, 1))];
  const netFlows = [...grossFlows, ...flows.fees.map((f) => irrFlow(f, -1)), ...flows.expenses.map((f) => irrFlow(f, -1))];
  const byDate = (a: IrrFlow, b: IrrFlow) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

  const included = [...flows.investments, ...flows.proceeds, ...flows.fees, ...flows.expenses];
  const firstFlow = included.reduce<string | null>((min, f) => (min == null || f.flowDate < min ? f.flowDate : min), null);
  const span = firstFlow ? daysBetween(firstFlow, asOf) : null;

  return {
    asOf,
    nav,
    navLines,
    flows,
    excluded,
    gross: metricSet(invested, distributed, nav, [...grossFlows.sort(byDate), ...navFlow], valued),
    net: metricSet(roundAmount(invested + costs), distributed, nav, [...netFlows.sort(byDate), ...navFlow], valued),
    shortHistory: span != null && span < DAYS_PER_YEAR,
  };
}

// ---------- over time ----------

export type MetricsPoint = {
  date: string;
  /** "Q3 2026" at quarter ends; the as-of date itself is labelled by the caller's `asOfLabel`. */
  label: string;
  grossTvpi: number | null;
  netTvpi: number | null;
  grossIrr: number | null;
  netIrr: number | null;
};

/**
 * Metrics at each quarter end from the vehicle's first investment or flow, plus the as-of
 * date itself. Empty when nothing happened on or before the as-of date.
 */
export function metricsOverTime(input: VehicleMetricsInput, asOfLabel: string): MetricsPoint[] {
  const starts = [
    ...input.flows.filter((f) => exclusionReason(f, input.asOf) == null).map((f) => f.flowDate),
    ...input.positions.map((p) => p.investedOn).filter((d) => d <= input.asOf),
  ];
  if (starts.length === 0) return [];
  const first = starts.reduce((min, d) => (d < min ? d : min));
  const dates = [...quarterEndsBefore(first, input.asOf), input.asOf];
  return dates.map((date) => {
    const m = computeVehicleMetrics({ ...input, asOf: date });
    return {
      date,
      label: date === input.asOf ? asOfLabel : quarterLabel(date),
      grossTvpi: m.gross.tvpi,
      netTvpi: m.net.tvpi,
      grossIrr: m.gross.irr,
      netIrr: m.net.irr,
    };
  });
}

// ---------- exposure ----------

export type ExposureRow = { key: string; label: string; cost: number; value: number; positions: number };

/**
 * Cost and current value of the active holdings, grouped by `groupOf` (sector, stage,
 * vintage, company...). Sorted by value, largest first.
 */
export function exposure(lines: readonly NavLine[], groupOf: (line: NavLine) => { key: string; label: string }): ExposureRow[] {
  const groups = new Map<string, ExposureRow>();
  for (const line of lines) {
    if (line.status !== "active" || line.basis === "converted") continue;
    const { key, label } = groupOf(line);
    const row = groups.get(key) ?? { key, label, cost: 0, value: 0, positions: 0 };
    row.cost = roundAmount(row.cost + line.cost);
    row.value = roundAmount(row.value + line.value);
    row.positions += 1;
    groups.set(key, row);
  }
  return [...groups.values()].sort((a, b) => b.value - a.value || b.cost - a.cost || a.label.localeCompare(b.label));
}
