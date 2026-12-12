/**
 * KPI views over founder updates: each company's latest month, runway, update status and
 * trends, and the same figures across the portfolio. Pure and clock-injected.
 */
import {
  computeRunway,
  expectedPeriod,
  periodLabel,
  periodOf,
  periodsEndingWith,
  runwayAlert,
  updateStatus,
  type UpdateStatus,
} from "./updates-rules";

/** Months shown on trend charts. */
export const TREND_MONTHS = 12;

export type UpdateFigures = {
  period: string;
  currency: string;
  mrr: number | null;
  burn: number | null;
  cash: number | null;
  runwayMonths: number | null;
  headcount: number | null;
};

export type KpiKey = "mrr" | "burn" | "cash" | "runwayMonths" | "headcount";

export type TrendPoint = { period: string; label: string; value: number | null };

export type CompanySnapshot = {
  latest: UpdateFigures | null;
  status: UpdateStatus;
  /** As reported, or cash ÷ burn when the founder left it empty. */
  runway: number | null;
  runwayAlert: boolean;
  /** MRR for the last TREND_MONTHS months, in the latest update's currency. */
  mrrTrend: TrendPoint[];
};

export function latestUpdate<T extends { period: string }>(updates: readonly T[]): T | null {
  return updates.reduce<T | null>((latest, u) => (!latest || u.period > latest.period ? u : latest), null);
}

/** Runway as reported, falling back to cash ÷ burn. */
export function effectiveRunway(update: UpdateFigures): number | null {
  return update.runwayMonths ?? computeRunway(update.cash, update.burn);
}

/**
 * One KPI by month for the periods given, oldest first. Money KPIs keep only months
 * reported in `currency`, so a currency change never mixes units on one chart.
 */
export function kpiTrend(
  updates: readonly UpdateFigures[],
  key: KpiKey,
  periods: readonly string[],
  currency?: string,
): TrendPoint[] {
  const byPeriod = new Map(updates.map((u) => [u.period, u]));
  return periods.map((period) => {
    const u = byPeriod.get(period);
    const value =
      !u || (currency != null && u.currency !== currency) ? null : key === "runwayMonths" ? effectiveRunway(u) : u[key];
    return { period, label: periodLabel(period), value };
  });
}

/** The last month a trend should end on: last month, or a later one someone already reported. */
export function trendEnd(updates: readonly { period: string }[], today: string): string {
  const expected = expectedPeriod(today);
  const latest = latestUpdate(updates)?.period;
  const current = periodOf(today);
  return latest && latest > expected && latest <= current ? latest : expected;
}

export function companySnapshot(
  company: { updatesEnabled: boolean; addedOn: string },
  updates: readonly UpdateFigures[],
  today: string,
): CompanySnapshot {
  const latest = latestUpdate(updates);
  const runway = latest ? effectiveRunway(latest) : null;
  const periods = periodsEndingWith(trendEnd(updates, today), TREND_MONTHS);
  return {
    latest,
    status: updateStatus({ ...company, latestPeriod: latest?.period ?? null }, today),
    runway,
    runwayAlert: runwayAlert(runway),
    mrrTrend: latest ? kpiTrend(updates, "mrr", periods, latest.currency) : [],
  };
}

export type PortfolioPoint = TrendPoint & { reporting: number };

/**
 * Sum of reported MRR by month, one series per reporting currency, counting the companies
 * that reported each month (a month with fewer reports reads lower for that reason alone).
 */
export function portfolioMrr(
  updates: readonly (UpdateFigures & { companyId: string })[],
  periods: readonly string[],
): { currency: string; points: PortfolioPoint[] }[] {
  const currencies = [...new Set(updates.filter((u) => u.mrr != null).map((u) => u.currency))].sort();
  return currencies.map((currency) => ({
    currency,
    points: periods.map((period) => {
      const rows = updates.filter((u) => u.period === period && u.currency === currency && u.mrr != null);
      return {
        period,
        label: periodLabel(period),
        value: rows.length > 0 ? rows.reduce((sum, u) => sum + u.mrr!, 0) : null,
        reporting: rows.length,
      };
    }),
  }));
}

/** Median runway across the companies that reported each month. */
export function portfolioRunway(updates: readonly UpdateFigures[], periods: readonly string[]): PortfolioPoint[] {
  return periods.map((period) => {
    const values = updates
      .filter((u) => u.period === period)
      .map(effectiveRunway)
      .filter((v): v is number => v != null)
      .sort((a, b) => a - b);
    const mid = Math.floor(values.length / 2);
    const median = values.length === 0 ? null : values.length % 2 ? values[mid]! : (values[mid - 1]! + values[mid]!) / 2;
    return { period, label: periodLabel(period), value: median, reporting: values.length };
  });
}

/** Change between the latest two reported values of a trend, e.g. +12% since Oct 2026. */
export function trendChange(points: readonly TrendPoint[]): { ratio: number; since: string } | null {
  const reported = points.filter((p) => p.value != null);
  if (reported.length < 2) return null;
  const last = reported[reported.length - 1]!.value!;
  const before = reported[reported.length - 2]!;
  if (before.value === 0) return null;
  return { ratio: (last - before.value!) / Math.abs(before.value!), since: before.label };
}
