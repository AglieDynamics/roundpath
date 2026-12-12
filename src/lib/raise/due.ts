/** Due-date wording for next steps and tasks. Pure; `today` is YYYY-MM-DD from the server. */
import { date, daysFromToday, relativeDays, toDate } from "@/lib/format";

export type DueTone = "overdue" | "today" | "upcoming";

const SPELL_OUT_DAYS = 14;

export function dueStatus(dueDate: string | null, today: string): { label: string; tone: DueTone } | null {
  const now = toDate(today);
  if (!dueDate || !now) return null;
  const days = daysFromToday(dueDate, now);
  if (days === null) return null;
  if (days < 0) return { label: `Overdue, due ${relativeDays(dueDate, now)}`, tone: "overdue" };
  if (days === 0) return { label: "Due today", tone: "today" };
  return { label: days > SPELL_OUT_DAYS ? `Due ${date(dueDate)}` : `Due ${relativeDays(dueDate, now)}`, tone: "upcoming" };
}
