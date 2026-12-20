/**
 * Submission tracker rules: labels, reply state, the 14-day reminder and KPIs.
 * Pure and clock-injected (dates are YYYY-MM-DD calendar days): safe for client, server and tests.
 */

export const SUBMISSION_STATUSES = ["submitted", "opened", "replied", "meeting", "passed", "no_response"] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

export const SUBMISSION_STATUS_LABEL: Record<SubmissionStatus, string> = {
  submitted: "Submitted",
  opened: "Opened",
  replied: "Replied",
  meeting: "Meeting",
  passed: "Passed",
  no_response: "No response",
};

export const SUBMISSION_CHANNELS = [
  "email",
  "warm_intro",
  "fund_portal",
  "accelerator",
  "roundpath_form",
  "event",
  "other",
] as const;
export type SubmissionChannel = (typeof SUBMISSION_CHANNELS)[number];

export const SUBMISSION_CHANNEL_LABEL: Record<SubmissionChannel, string> = {
  email: "Email",
  warm_intro: "Warm intro",
  fund_portal: "Fund portal",
  accelerator: "Accelerator",
  roundpath_form: "RoundPath form",
  event: "Event",
  other: "Other",
};

/** Channels a founder logs by hand. RoundPath form submissions are recorded by the form itself. */
export const LOGGABLE_CHANNELS: readonly SubmissionChannel[] = SUBMISSION_CHANNELS.filter((c) => c !== "roundpath_form");

/** Statuses that mean the investor answered. */
export const REPLY_STATUSES: readonly SubmissionStatus[] = ["replied", "meeting", "passed"];

export const REMINDER_AFTER_DAYS = 14;
/** Reminders go out at this hour (UTC) on the due day. */
export const REMINDER_HOUR_UTC = 9;

type SubmissionLike = { status: SubmissionStatus; respondedOn: string | null };

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;

function utcDay(ymd: string): number {
  const m = YMD.exec(ymd);
  if (!m) throw new RangeError(`Expected a YYYY-MM-DD date, got "${ymd}"`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** Whole calendar days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((utcDay(to) - utcDay(from)) / 86_400_000);
}

export function addDays(ymd: string, days: number): string {
  return new Date(utcDay(ymd) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Still waiting on the investor: sent or opened, with no response recorded. */
export function isAwaitingReply(s: SubmissionLike): boolean {
  return (s.status === "submitted" || s.status === "opened") && !s.respondedOn;
}

export function hasReply(s: SubmissionLike): boolean {
  return REPLY_STATUSES.includes(s.status) || (s.respondedOn != null && s.status !== "no_response");
}

/** Waiting for REMINDER_AFTER_DAYS or more. */
export function isOverdue(s: SubmissionLike & { submittedOn: string }, today: string): boolean {
  return isAwaitingReply(s) && daysBetween(s.submittedOn, today) >= REMINDER_AFTER_DAYS;
}

/** When the no-reply reminder runs: 09:00 UTC on the 14th calendar day after submission. */
export function reminderRunAt(submittedOn: string): Date {
  const due = utcDay(addDays(submittedOn, REMINDER_AFTER_DAYS));
  return new Date(due + REMINDER_HOUR_UTC * 3_600_000);
}

/** One reminder per submission and submission date. */
export function reminderDedupeKey(submissionId: string, submittedOn: string): string {
  return `raise.submission_reminder:${submissionId}:${submittedOn}`;
}

export type SubmissionKpis = {
  total: number;
  replies: number;
  /** Replies over submissions, 0..1; null with no submissions. */
  replyRate: number | null;
  meetings: number;
  overdue: number;
};

export function submissionKpis(rows: readonly (SubmissionLike & { submittedOn: string })[], today: string): SubmissionKpis {
  const replies = rows.filter(hasReply).length;
  return {
    total: rows.length,
    replies,
    replyRate: rows.length > 0 ? replies / rows.length : null,
    meetings: rows.filter((s) => s.status === "meeting").length,
    overdue: rows.filter((s) => isOverdue(s, today)).length,
  };
}
