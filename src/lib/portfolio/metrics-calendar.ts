/**
 * Calendar arithmetic on YYYY-MM-DD strings for holdings and fund metrics. Calendar days
 * are read as UTC dates, so results never shift with the server's time zone. Pure.
 */

const DAY_MS = 86_400_000;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Milliseconds at UTC midnight of a real calendar date, or null. */
export function parseIsoDate(value: string): number | null {
  const m = ISO_DATE.exec(value);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const ms = Date.UTC(year, month, day);
  const d = new Date(ms);
  return d.getUTCFullYear() === year && d.getUTCMonth() === month && d.getUTCDate() === day ? ms : null;
}

export function isIsoDate(value: string): boolean {
  return parseIsoDate(value) != null;
}

function fromUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (negative when `to` is earlier), or null for a bad date. */
export function daysBetween(from: string, to: string): number | null {
  const a = parseIsoDate(from);
  const b = parseIsoDate(to);
  if (a == null || b == null) return null;
  return Math.round((b - a) / DAY_MS);
}

/** Last day of the calendar quarter `date` falls in. */
export function quarterEndOf(date: string): string {
  const ms = parseIsoDate(date);
  if (ms == null) throw new RangeError(`Not a calendar date: ${date}`);
  const d = new Date(ms);
  const lastMonth = Math.floor(d.getUTCMonth() / 3) * 3 + 2;
  return fromUtc(Date.UTC(d.getUTCFullYear(), lastMonth + 1, 0));
}

/** Quarter ends from the quarter of `from` up to, but not including, `to`. */
export function quarterEndsBefore(from: string, to: string): string[] {
  const out: string[] = [];
  let q = quarterEndOf(from);
  while (q < to) {
    out.push(q);
    const next = parseIsoDate(q)! + DAY_MS;
    q = quarterEndOf(fromUtc(next));
  }
  return out;
}

/** "Q4 2026" for any date in that quarter. */
export function quarterLabel(date: string): string {
  const ms = parseIsoDate(date);
  if (ms == null) return date;
  const d = new Date(ms);
  return `Q${Math.floor(d.getUTCMonth() / 3) + 1} ${d.getUTCFullYear()}`;
}

export function yearOf(date: string): number {
  return Number(date.slice(0, 4));
}
