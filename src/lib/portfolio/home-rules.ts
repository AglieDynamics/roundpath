/**
 * What the Portfolio home flags: deals whose next step is overdue or due this week, and
 * portfolio companies late with their monthly update. Pure; `today` is YYYY-MM-DD.
 */
import { daysFromToday, isoDate, toDate } from "@/lib/format";
import { DEAL_STAGES, type DealStage } from "@/lib/taxonomy";
import { isOpenStage } from "./deals-rules";

/** Next steps due within this many days count as due this week. */
export const DUE_SOON_DAYS = 7;

/** A month's update is due by this day of the following month. */
export const UPDATE_DUE_DAY = 10;

export function stageCounts(deals: readonly { stage: DealStage }[]): Record<DealStage, number> {
  const counts = Object.fromEntries(DEAL_STAGES.map((s) => [s, 0])) as Record<DealStage, number>;
  for (const deal of deals) counts[deal.stage] += 1;
  return counts;
}

/** Open deals with a next step overdue or due within a week, most urgent first. */
export function dealsAwaitingAction<T extends { stage: DealStage; dueDate: string | null }>(deals: readonly T[], today: string): T[] {
  const now = toDate(today);
  if (!now) return [];
  return deals
    .filter((d) => {
      if (!isOpenStage(d.stage) || !d.dueDate) return false;
      const days = daysFromToday(d.dueDate, now);
      return days !== null && days <= DUE_SOON_DAYS;
    })
    .sort((a, b) => a.dueDate!.localeCompare(b.dueDate!));
}

/**
 * The latest period an update is due for on `today`: last month once the due day has
 * passed, otherwise the month before. Null when `today` isn't a date.
 */
export function expectedPeriod(today: string): string | null {
  const d = toDate(today);
  if (!d) return null;
  const monthsBack = d.getDate() > UPDATE_DUE_DAY ? 1 : 2;
  return isoDate(new Date(d.getFullYear(), d.getMonth() - monthsBack, 1)).slice(0, 7);
}

export type UpdateStatus = {
  updatesEnabled: boolean;
  /** Latest period with an update, "YYYY-MM", or null when none has arrived. */
  latestPeriod: string | null;
  createdAt: Date;
};

/**
 * Late when updates are on and the expected month's update hasn't arrived. Companies added
 * after that month ended aren't expected to report on it.
 */
export function isUpdateOverdue(company: UpdateStatus, today: string): boolean {
  const expected = expectedPeriod(today);
  if (!company.updatesEnabled || !expected) return false;
  if (company.latestPeriod !== null && company.latestPeriod >= expected) return false;
  const start = toDate(`${expected}-01`);
  if (!start) return false;
  return company.createdAt < new Date(start.getFullYear(), start.getMonth() + 1, 1);
}

/** "2026-10" as "October 2026". */
export function periodLabel(period: string): string {
  const d = toDate(`${period}-01`);
  return d ? d.toLocaleDateString("en-GB", { month: "long", year: "numeric" }) : period;
}
