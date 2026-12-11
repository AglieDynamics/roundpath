/**
 * Display formatting shared by server and client. Numbers render with tabular figures in
 * CSS; these helpers only produce text. Unknown values render as an en dash.
 */

export const DASH = "–";

const SYMBOL: Record<string, string> = { EUR: "€", USD: "$", GBP: "£", CHF: "CHF ", AED: "AED " };

/** Compact money: €1.5M, $250K, £980. */
export function money(value: number | null | undefined, currency = "EUR"): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  const sym = SYMBOL[currency] ?? `${currency} `;
  const compact = (n: number, unit: string) => `${trimZeros(n.toFixed(n >= 100 ? 0 : n >= 10 ? 1 : 2))}${unit}`;
  if (abs >= 1e9) return `${sign}${sym}${compact(abs / 1e9, "B")}`;
  if (abs >= 1e6) return `${sign}${sym}${compact(abs / 1e6, "M")}`;
  if (abs >= 1e4) return `${sign}${sym}${compact(abs / 1e3, "K")}`;
  return `${sign}${sym}${Math.round(abs).toLocaleString("en-GB")}`;
}

/** Exact money for statements and ledgers: €1,250,000.00 */
export function moneyExact(value: number | null | undefined, currency = "EUR"): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  return new Intl.NumberFormat("en-GB", { style: "currency", currency, minimumFractionDigits: 2 }).format(value);
}

function trimZeros(s: string): string {
  return s.includes(".") ? s.replace(/\.?0+$/, "") : s;
}

export function integer(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  return Math.round(value).toLocaleString("en-GB");
}

/** 0.1234 -> "12.3%" when ratio; 12.34 -> "12.3%" when already a percent. */
export function percent(value: number | null | undefined, opts: { ratio?: boolean; digits?: number } = {}): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  const pct = opts.ratio ? value * 100 : value;
  return `${pct.toFixed(opts.digits ?? 1)}%`;
}

/** Investment multiple, e.g. 2.35× */
export function multiple(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  return `${value.toFixed(2)}×`;
}

/** Parses user-typed amounts such as "1,500,000", "1.5m", "250k". */
export function parseAmount(input: string | null | undefined): number | null {
  if (input == null) return null;
  const s = String(input).trim().toLowerCase().replace(/[,\s€$£]/g, "");
  if (s === "") return null;
  const m = /^(-?\d+(?:\.\d+)?)([kmb])?$/.exec(s);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2] === "k" ? 1e3 : m[2] === "m" ? 1e6 : m[2] === "b" ? 1e9 : 1;
  return Number.isFinite(n) ? n * unit : null;
}

/** "10 Dec 2026" from a Date or a YYYY-MM-DD string (read as a calendar date, not UTC). */
export function date(value: Date | string | null | undefined): string {
  const d = toDate(value);
  return d ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : DASH;
}

export function dateTime(value: Date | string | null | undefined): string {
  const d = toDate(value);
  return d
    ? d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : DASH;
}

export function toDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (ymd) return new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Local calendar date as YYYY-MM-DD. */
export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Whole days from today to the given date (negative when in the past). */
export function daysFromToday(value: Date | string | null | undefined, now = new Date()): number | null {
  const d = toDate(value);
  if (!d) return null;
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((target.getTime() - start.getTime()) / 86_400_000);
}

export function relativeDays(value: Date | string | null | undefined, now = new Date()): string {
  const n = daysFromToday(value, now);
  if (n == null) return DASH;
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}

export function fileSize(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Milliseconds as "2m 05s" for reading-time displays. */
export function duration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${String(s % 60).padStart(2, "0")}s`;
}
