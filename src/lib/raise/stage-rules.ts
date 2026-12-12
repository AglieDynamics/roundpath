/**
 * Rules for moving an investor across the raise board. Pure, so the outcome rules that
 * feed the Matching Engine can be unit-tested; the database side lives in stage-change.ts.
 */
import { RAISE_STAGES, type RaiseStage } from "@/lib/taxonomy";

/** Stages on the way to a commitment, in order. Passed sits outside the funnel. */
export type FunnelStage = Exclude<RaiseStage, "passed">;
export const FUNNEL_STAGES: readonly FunnelStage[] = RAISE_STAGES.filter((s): s is FunnelStage => s !== "passed");

export function isRaiseStage(value: string): value is RaiseStage {
  return (RAISE_STAGES as readonly string[]).includes(value);
}

/** Position in the funnel, or -1 for Passed. */
export function funnelIndex(stage: RaiseStage): number {
  return stage === "passed" ? -1 : FUNNEL_STAGES.indexOf(stage);
}

const MEETING_INDEX = funnelIndex("meeting");

/** Meeting, diligence, term sheet or committed: the investor has engaged. */
export function isMeetingOrLater(stage: RaiseStage): boolean {
  return funnelIndex(stage) >= MEETING_INDEX;
}

/** The investor answered: they took a meeting (or went further), or passed. */
export function isReplyStage(stage: RaiseStage): boolean {
  return stage === "passed" || isMeetingOrLater(stage);
}

/** Outcome kinds the raise board records for the Matching Engine's learning layers. */
export type LearningOutcome = "reply" | "meeting" | "pass" | "investment";

/** Outcomes a card has earned once it reaches a stage. */
export function outcomesForStage(stage: RaiseStage): LearningOutcome[] {
  if (stage === "passed") return ["reply", "pass"];
  if (stage === "committed") return ["reply", "meeting", "investment"];
  if (isMeetingOrLater(stage)) return ["reply", "meeting"];
  return [];
}

export type StageCardState = {
  stage: RaiseStage;
  /** Directory investor the card is linked to; manual entries have none. */
  investorId: string | null;
  firstContactAt: Date | null;
  firstReplyAt: Date | null;
};

export type StageChangePlan = {
  /** First time the card leaves Target. */
  setFirstContactAt: boolean;
  /** First time the card reaches Meeting or later, or Passed. */
  setFirstReplyAt: boolean;
  /** Count an intro in investor_stats (linked cards, first time leaving Target). */
  countIntro: boolean;
  /** Outcomes to record for linked cards; the store skips any already recorded for the card. */
  outcomes: LearningOutcome[];
};

/** What a move to `to` sets and records. Null when the stage does not change. */
export function planStageChange(card: StageCardState, to: RaiseStage): StageChangePlan | null {
  if (card.stage === to) return null;
  const linked = card.investorId !== null;
  const firstContact = card.firstContactAt === null && to !== "target";
  return {
    setFirstContactAt: firstContact,
    setFirstReplyAt: card.firstReplyAt === null && isReplyStage(to),
    countIntro: linked && firstContact,
    outcomes: linked ? outcomesForStage(to) : [],
  };
}

/** Input to the outcome's dedupe hash: one outcome of each kind per board card, ever. */
export function outcomeDedupeKey(raiseInvestorId: string, kind: LearningOutcome): string {
  return `${raiseInvestorId}:${kind}`;
}

/**
 * A tracked deck link went to an investor still in Target or Intro requested: the board
 * suggests moving them to Deck sent. Creating a link never moves the card by itself.
 */
export function suggestsDeckSent(stage: RaiseStage, hasDeckLink: boolean): boolean {
  return hasDeckLink && (stage === "target" || stage === "intro_requested");
}
