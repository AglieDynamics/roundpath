/**
 * Which outcomes a source record has earned, and when. Pure, so the rules are unit-tested; the
 * rollup feeds it records from the raise board (founder side) and from deals and pitch
 * applications in investor workspaces linked to a directory investor (investor side).
 *
 * A record earns each kind at most once, ever: moving a card back does not undo a meeting
 * that happened. The one provisional kind is no reply, which a later reply replaces.
 */
import type { ApplicationStatus } from "@/lib/intake/triage-rules";
import { hasReply, type SubmissionStatus } from "@/lib/raise/submission-rules";
import { isMeetingOrLater, isReplyStage } from "@/lib/raise/stage-rules";
import type { DealStage, RaiseStage } from "@/lib/taxonomy";
import { NO_REPLY_AFTER_DAYS, addDays, type OutcomeKind } from "./model";

export type DerivedOutcome = { kind: OutcomeKind; at: Date };

/** A raise board card linked to a directory investor, with everything that shows a reply. */
export type RaiseCardActivity = {
  stage: RaiseStage;
  stageChangedAt: Date;
  /** Every stage the card was moved to, from its stage history. */
  stageEvents: readonly { stage: RaiseStage; at: Date }[];
  firstContactAt: Date | null;
  firstReplyAt: Date | null;
  /** Earliest outreach logged from the investor, to the investor, and as a meeting. */
  outreach: { inboundAt: Date | null; outboundAt: Date | null; meetingAt: Date | null };
  /** Submissions linked to the card; dates are YYYY-MM-DD calendar days. */
  submissions: readonly { status: SubmissionStatus; submittedOn: string; respondedOn: string | null }[];
};

/** A calendar day (YYYY-MM-DD) as the start of that day in UTC. */
function fromYmd(ymd: string): Date {
  return new Date(`${ymd}T00:00:00Z`);
}

function earliest(dates: readonly (Date | null)[]): Date | null {
  let first: Date | null = null;
  for (const d of dates) if (d && (!first || d < first)) first = d;
  return first;
}

function present(kind: OutcomeKind, at: Date | null): DerivedOutcome[] {
  return at ? [{ kind, at }] : [];
}

/** A reply, or a no reply once a contact has waited NO_REPLY_AFTER_DAYS without one. */
function contactOutcome(replyAt: Date | null, contactAt: Date | null, now: Date): DerivedOutcome[] {
  if (replyAt) return [{ kind: "reply", at: replyAt }];
  if (!contactAt) return [];
  const due = addDays(contactAt, NO_REPLY_AFTER_DAYS);
  return due <= now ? [{ kind: "no_reply", at: due }] : [];
}

/**
 * A card's outcomes. Reply: the card reached Meeting or later or Passed, or the investor
 * answered in outreach or on a submission. Meeting: Meeting or later, or a meeting logged.
 * Investment: Committed. Pass: Passed, or a submission marked passed. Contact: the card left
 * Target, or outreach or a submission went to the investor.
 */
export function deriveRaiseCardOutcomes(card: RaiseCardActivity, now: Date): DerivedOutcome[] {
  const reached = [...card.stageEvents, { stage: card.stage, at: card.stageChangedAt }];
  const reachedAt = (test: (stage: RaiseStage) => boolean) => earliest(reached.filter((r) => test(r.stage)).map((r) => r.at));
  const answered = card.submissions.filter(hasReply);
  const answeredAt = (test: (status: SubmissionStatus) => boolean) =>
    earliest(answered.filter((s) => test(s.status)).map((s) => fromYmd(s.respondedOn ?? s.submittedOn)));

  const replyAt = earliest([
    reachedAt(isReplyStage),
    card.firstReplyAt,
    card.outreach.inboundAt,
    card.outreach.meetingAt,
    answeredAt(() => true),
  ]);
  const contactAt = earliest([
    card.firstContactAt,
    reachedAt((stage) => stage !== "target"),
    card.outreach.outboundAt,
    ...card.submissions.map((s) => fromYmd(s.submittedOn)),
  ]);
  return [
    ...contactOutcome(replyAt, contactAt, now),
    ...present("meeting", earliest([reachedAt(isMeetingOrLater), card.outreach.meetingAt, answeredAt((s) => s === "meeting")])),
    ...present("investment", reachedAt((stage) => stage === "committed")),
    ...present("pass", earliest([reachedAt((stage) => stage === "passed"), answeredAt((s) => s === "passed")])),
  ];
}

/** Deal stages that mean the team met the company: diligence, IC, term sheet and closed. */
const MET_DEAL_STAGES: ReadonlySet<DealStage> = new Set(["diligence", "ic", "term_sheet", "closed"]);

export type DealActivity = { stage: DealStage; stageChangedAt: Date; passedAt: Date | null };

/**
 * A deal's outcomes on the investor side, dated by its last stage change (the stage history
 * is not kept on the deal). Deals record no reply: who started the conversation is unknown.
 */
export function deriveDealOutcomes(deal: DealActivity): DerivedOutcome[] {
  if (deal.stage === "passed") return [{ kind: "pass", at: deal.passedAt ?? deal.stageChangedAt }];
  return [
    ...(MET_DEAL_STAGES.has(deal.stage) ? [{ kind: "meeting" as const, at: deal.stageChangedAt }] : []),
    ...(deal.stage === "closed" ? [{ kind: "investment" as const, at: deal.stageChangedAt }] : []),
  ];
}

export type ApplicationActivity = { status: ApplicationStatus; submittedAt: Date; updatedAt: Date };

/**
 * A pitch application's outcomes. Any triage decision is the investor answering the founder;
 * an application left New for NO_REPLY_AFTER_DAYS is a no reply. Dated by the last change.
 */
export function deriveApplicationOutcomes(app: ApplicationActivity, now: Date): DerivedOutcome[] {
  const decided = app.status !== "new";
  return [
    ...contactOutcome(decided ? app.updatedAt : null, app.submittedAt, now),
    ...(app.status === "diligence" || app.status === "invested" ? [{ kind: "meeting" as const, at: app.updatedAt }] : []),
    ...(app.status === "invested" ? [{ kind: "investment" as const, at: app.updatedAt }] : []),
    ...(app.status === "passed" ? [{ kind: "pass" as const, at: app.updatedAt }] : []),
  ];
}
