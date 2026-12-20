/**
 * Triage of pitch applications: which status can follow which, how a status maps to the deal
 * pipeline, the reply templates, and the order applications are listed in. Scores rank
 * applications; they never move one. Every status change is a person's decision. Pure.
 */
import type { ValidationCheck } from "@/db/schema";
import { money } from "@/lib/format";
import { COMPANY_STAGE_LABEL, type CompanyStage, type DealStage } from "@/lib/taxonomy";

export const APPLICATION_STATUSES = ["new", "screening", "diligence", "more_info_requested", "passed", "invested"] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const APPLICATION_STATUS_LABEL: Record<ApplicationStatus, string> = {
  new: "New",
  screening: "Screening",
  diligence: "Diligence",
  more_info_requested: "More requested",
  passed: "Passed",
  invested: "Invested",
};

export const SCORING_STATUS_LABEL = {
  pending: "Queued",
  scoring: "Scoring",
  scored: "Scored",
  failed: "Scoring failed",
} as const;

/** Statuses each status can move to. Passed applications can be reopened into screening. */
export const NEXT_STATUSES: Record<ApplicationStatus, readonly ApplicationStatus[]> = {
  new: ["screening", "more_info_requested", "passed"],
  more_info_requested: ["screening", "more_info_requested", "passed"],
  screening: ["diligence", "passed"],
  diligence: ["invested", "passed"],
  passed: ["screening"],
  invested: [],
};

export function canMoveTo(from: ApplicationStatus, to: ApplicationStatus): boolean {
  return NEXT_STATUSES[from].includes(to);
}

/** Statuses the API's PATCH /applications/{id}/status accepts. */
export const API_STATUS_TARGETS = ["screening", "diligence", "passed", "invested"] as const;
export type ApiStatusTarget = (typeof API_STATUS_TARGETS)[number];

/** Where the application's deal sits for each status (no deal moves for "more requested"). */
export const DEAL_STAGE_FOR_STATUS: Partial<Record<ApplicationStatus, DealStage>> = {
  screening: "screening",
  diligence: "diligence",
  invested: "closed",
  passed: "passed",
};

export const PASS_REASON_MAX = 300;
export const REPLY_MAX = 5000;

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}

type ReplyContext = { founderName: string; companyName: string; investorName: string; senderName: string };

/** Starting text for a pass reply; the investor edits it before it goes. */
export function passReplyTemplate(c: ReplyContext): string {
  return [
    `Hi ${firstName(c.founderName)},`,
    "",
    `Thank you for sending ${c.companyName} to ${c.investorName}. We read every application, and we’ve decided not to take this one further.`,
    "",
    "This is about fit with what we invest in right now, not a judgement of your company. We wish you the best with the round.",
    "",
    c.senderName,
    c.investorName,
  ].join("\n");
}

/** Starting text for asking the founder for more material. */
export function moreInfoTemplate(c: ReplyContext): string {
  return [
    `Hi ${firstName(c.founderName)},`,
    "",
    `Thanks for applying to ${c.investorName} with ${c.companyName}. Before we decide, could you send us:`,
    "",
    "- ",
    "",
    "Reply to this email with the material and we’ll pick it up from there.",
    "",
    c.senderName,
    c.investorName,
  ].join("\n");
}

/** The deal's notes when an application moves to screening: who applied and how to reach them. */
export function dealNotesFromApplication(app: {
  founderName: string;
  founderEmail: string;
  website: string;
  stage: CompanyStage;
  roundSize: number;
  currency: string;
  oneLiner: string;
  fitScore: number | null;
}): string {
  return [
    `From the pitch form. Founder: ${app.founderName} <${app.founderEmail}>.`,
    `${app.oneLiner}`,
    `${COMPANY_STAGE_LABEL[app.stage]}, raising ${money(app.roundSize, app.currency)}. Website: ${app.website}.`,
    app.fitScore === null ? "Fit score not ready yet." : `Fit score ${app.fitScore} out of 100.`,
  ].join("\n");
}

export const TRIAGE_VIEWS = ["review", "active", "closed", "all"] as const;
export type TriageView = (typeof TRIAGE_VIEWS)[number];

export const TRIAGE_VIEW_LABEL: Record<TriageView, string> = {
  review: "To review",
  active: "In progress",
  closed: "Closed",
  all: "All",
};

export const TRIAGE_VIEW_STATUSES: Record<TriageView, readonly ApplicationStatus[]> = {
  review: ["new", "more_info_requested"],
  active: ["screening", "diligence"],
  closed: ["passed", "invested"],
  all: APPLICATION_STATUSES,
};

export function readTriageView(value: string | string[] | undefined): TriageView {
  return TRIAGE_VIEWS.find((v) => v === value) ?? "review";
}

/** Highest fit first; unscored applications after scored ones; newest first among equals. */
export function compareForTriage(
  a: { fitScore: number | null; submittedAt: Date },
  b: { fitScore: number | null; submittedAt: Date },
): number {
  const sa = a.fitScore ?? -1;
  const sb = b.fitScore ?? -1;
  return sb - sa || b.submittedAt.getTime() - a.submittedAt.getTime();
}

export type ApplicationTag = { label: string; tone: "neutral" | "warn" | "danger" };

const CHECK_TAG: Partial<Record<ValidationCheck["check"], string>> = {
  domain_resolves: "Domain not confirmed",
  email_domain: "Email off domain",
  file_type: "No deck",
};

/** Short tags for the list: thesis fit, repeat applications, checks that didn't pass, scoring trouble. */
export function applicationTags(app: {
  outOfThesis: boolean;
  duplicateOfId: string | null;
  validation: readonly ValidationCheck[];
  scoringStatus: keyof typeof SCORING_STATUS_LABEL;
  channel: "form" | "api" | "intro";
}): ApplicationTag[] {
  const tags: ApplicationTag[] = [];
  if (app.outOfThesis) tags.push({ label: "Out of thesis", tone: "warn" });
  if (app.duplicateOfId) tags.push({ label: "Applied before", tone: "neutral" });
  for (const check of app.validation) {
    const label = CHECK_TAG[check.check];
    if (!check.ok && label) tags.push({ label, tone: "warn" });
  }
  if (app.scoringStatus === "failed") tags.push({ label: "Scoring failed", tone: "danger" });
  if (app.channel === "api") tags.push({ label: "Via API", tone: "neutral" });
  return tags;
}
