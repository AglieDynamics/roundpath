/**
 * What the Portfolio home flags: deals whose next step is overdue or due this week.
 * Late founder updates use `updateStatus` in updates-rules. Pure; `today` is YYYY-MM-DD.
 */
import { daysFromToday, toDate } from "@/lib/format";
import { DEAL_STAGES, type DealStage } from "@/lib/taxonomy";
import { isOpenStage } from "./deals-rules";

/** Next steps due within this many days count as due this week. */
export const DUE_SOON_DAYS = 7;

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
