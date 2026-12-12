/**
 * Rules for founder monthly updates: periods, runway, update status, the edit window and
 * reminder spacing. Pure and clock-injected: safe for client, server and tests.
 */
import { DASH } from "@/lib/format";
import { daysBetween } from "./metrics-calendar";

/** Runway under this many months is flagged. */
export const RUNWAY_ALERT_MONTHS = 6;
/** Reminders for last month's update start on this day of the month. */
export const REMINDERS_FROM_DAY = 5;
/** From this day of the month, a missing update for last month is overdue. */
export const OVERDUE_FROM_DAY = 15;
/** A founder can edit an update from the same browser for this long after sending it. */
export const EDIT_WINDOW_DAYS = 30;
/** At most one reminder per company in this many days. */
export const REMINDER_GAP_DAYS = 7;
/** Months a founder can pick on the update form, counting back from this month. */
export const PERIOD_CHOICES = 24;

export const HIGHLIGHTS_MAX = 4000;
export const ASKS_MAX = 2000;

const PERIOD = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** YYYY-MM */
export function isPeriod(value: string): boolean {
  return PERIOD.test(value);
}

/** The YYYY-MM a YYYY-MM-DD day falls in. */
export function periodOf(day: string): string {
  return day.slice(0, 7);
}

export function shiftPeriod(period: string, months: number): string {
  const m = PERIOD.exec(period);
  if (!m) throw new RangeError(`Not a period: ${period}`);
  const index = Number(m[1]) * 12 + Number(m[2]) - 1 + months;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** The month founders report on: the one before `today`'s. */
export function expectedPeriod(today: string): string {
  return shiftPeriod(periodOf(today), -1);
}

/** "Nov 2026" */
export function periodLabel(period: string): string {
  const m = PERIOD.exec(period);
  if (!m) return period;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1)).toLocaleDateString("en-GB", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Months a founder can report on, newest first: this month back PERIOD_CHOICES months. */
export function periodChoices(today: string): string[] {
  const current = periodOf(today);
  return Array.from({ length: PERIOD_CHOICES }, (_, i) => shiftPeriod(current, -i));
}

/** The last `count` periods ending with `last`, oldest first (for trend charts). */
export function periodsEndingWith(last: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => shiftPeriod(last, i - count + 1));
}

/**
 * Months of cash left at the current burn, to one decimal. Null when it can't be told:
 * cash or burn missing, or the company isn't burning cash.
 */
export function computeRunway(cash: number | null, burn: number | null): number | null {
  if (cash == null || burn == null || !Number.isFinite(cash) || !Number.isFinite(burn) || burn <= 0) return null;
  return Math.max(0, Math.round((cash / burn) * 10) / 10);
}

export function runwayAlert(months: number | null): boolean {
  return months != null && months < RUNWAY_ALERT_MONTHS;
}

export function runwayLabel(months: number | null): string {
  if (months == null || !Number.isFinite(months)) return DASH;
  const rounded = Math.round(months * 10) / 10;
  return `${rounded.toLocaleString("en-GB", { maximumFractionDigits: 1 })} ${rounded === 1 ? "month" : "months"}`;
}

export type UpdateStatus = "on_time" | "due" | "overdue" | "off";

export const UPDATE_STATUS_LABEL: Record<UpdateStatus, string> = {
  on_time: "On time",
  due: "Due",
  overdue: "Overdue",
  off: "Updates off",
};

/**
 * Where a company stands for last month's update. On time once it has an update for last
 * month (or later); due until the OVERDUE_FROM_DAY; overdue after that, except for companies
 * added this month, which get until next month.
 */
export function updateStatus(
  company: { updatesEnabled: boolean; addedOn: string; latestPeriod: string | null },
  today: string,
): UpdateStatus {
  if (!company.updatesEnabled) return "off";
  if (company.latestPeriod != null && company.latestPeriod >= expectedPeriod(today)) return "on_time";
  const day = Number(today.slice(8, 10));
  const addedThisMonth = periodOf(company.addedOn) >= periodOf(today);
  return day < OVERDUE_FROM_DAY || addedThisMonth ? "due" : "overdue";
}

/** Whether an update sent at `submittedAt` can still be edited by its submitter. */
export function withinEditWindow(submittedAt: Date, now: Date): boolean {
  return now.getTime() - submittedAt.getTime() <= EDIT_WINDOW_DAYS * 86_400_000;
}

/** Reminders for last month's update go out from REMINDERS_FROM_DAY on. */
export function remindersOpen(today: string): boolean {
  return Number(today.slice(8, 10)) >= REMINDERS_FROM_DAY;
}

/**
 * At most one reminder a week, counted in calendar days (UTC) so a daily job that runs a
 * little earlier one day still sends on the seventh day.
 */
export function reminderDue(lastReminderAt: Date | null, now: Date): boolean {
  if (!lastReminderAt) return true;
  const days = daysBetween(lastReminderAt.toISOString().slice(0, 10), now.toISOString().slice(0, 10));
  return days != null && days >= REMINDER_GAP_DAYS;
}

/** Update link slugs are `randomToken(16)`: 22 base64url characters. Anything else is not a link. */
export function isUpdateSlug(value: string): boolean {
  return /^[A-Za-z0-9_-]{22}$/.test(value);
}
