/**
 * Reporting periods for LP letters and statements: calendar quarters written "2026-Q4".
 * Calendar days are YYYY-MM-DD strings read as UTC dates. Pure: safe for client, server and tests.
 */

export type ReportPeriod = {
  /** "2026-Q4" */
  id: string;
  year: number;
  quarter: 1 | 2 | 3 | 4;
  /** First day of the quarter, YYYY-MM-DD. */
  start: string;
  /** Last day of the quarter, YYYY-MM-DD. */
  end: string;
  /** "Q4 2026" */
  label: string;
  /** The quarter's months as YYYY-MM, for matching monthly founder updates. */
  months: [string, string, string];
};

const PERIOD = /^(\d{4})-Q([1-4])$/;
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** The period for "2026-Q4", or null when the text isn't a quarter between 2000 and 2100. */
export function parsePeriod(value: string): ReportPeriod | null {
  const m = PERIOD.exec(value);
  if (!m) return null;
  const year = Number(m[1]);
  if (year < 2000 || year > 2100) return null;
  const quarter = Number(m[2]) as ReportPeriod["quarter"];
  const firstMonth = (quarter - 1) * 3 + 1;
  const lastMonth = firstMonth + 2;
  return {
    id: value,
    year,
    quarter,
    start: `${year}-${pad(firstMonth)}-01`,
    end: `${year}-${pad(lastMonth)}-${pad(lastDayOfMonth(year, lastMonth))}`,
    label: `Q${quarter} ${year}`,
    months: [`${year}-${pad(firstMonth)}`, `${year}-${pad(firstMonth + 1)}`, `${year}-${pad(lastMonth)}`],
  };
}

/** The quarter a YYYY-MM-DD date falls in. */
export function periodOf(date: string): ReportPeriod {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const period = parsePeriod(`${year}-Q${Math.floor((month - 1) / 3) + 1}`);
  if (!period) throw new RangeError(`Not a reportable date: ${date}`);
  return period;
}

/** The quarter before `period`. */
export function previousPeriod(period: ReportPeriod): ReportPeriod {
  const id = period.quarter === 1 ? `${period.year - 1}-Q4` : `${period.year}-Q${period.quarter - 1}`;
  const previous = parsePeriod(id);
  if (!previous) throw new RangeError(`No quarter before ${period.id}`);
  return previous;
}

/** The current quarter and the `count - 1` before it, newest first: the periods a report can cover. */
export function reportablePeriods(today: string, count = 8): ReportPeriod[] {
  const out: ReportPeriod[] = [periodOf(today)];
  while (out.length < count) out.push(previousPeriod(out[out.length - 1]!));
  return out;
}

/** The quarter to suggest by default: the last one that has ended. */
export function defaultPeriod(today: string): ReportPeriod {
  return previousPeriod(periodOf(today));
}

/**
 * The date a period's figures are taken at: its last day, or today while the quarter is
 * still running (nothing after today exists yet, and NAV is never dated in the future).
 */
export function periodAsOf(period: ReportPeriod, today: string): string {
  return period.end < today ? period.end : today;
}

/** A period has started (its figures can be generated) on or before today. */
export function periodStarted(period: ReportPeriod, today: string): boolean {
  return period.start <= today;
}

/** "Oct 2026" for a YYYY-MM month. */
export function monthLabel(month: string): string {
  const index = Number(month.slice(5, 7)) - 1;
  return `${MONTH_NAMES[index] ?? month.slice(5, 7)} ${month.slice(0, 4)}`;
}
