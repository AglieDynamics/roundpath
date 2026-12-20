/**
 * Round dashboard figures from the board and its stage history. Pure and clock-injected
 * (today is passed in as YYYY-MM-DD) so the numbers can be unit-tested.
 */
import { RAISE_STAGES, type RaiseStage } from "@/lib/taxonomy";
import { FUNNEL_STAGES, funnelIndex, isMeetingOrLater, type FunnelStage } from "./stage-rules";

const DAY_MS = 86_400_000;

/** Calendar date before today. Dates are YYYY-MM-DD, so string order is date order. */
export function isOverdue(dueDate: string | null, today: string): boolean {
  return dueDate !== null && dueDate < today;
}

/** Money committed to the round: amounts on investors in the Committed column. */
export function committedTotal(cards: readonly { stage: RaiseStage; amountCommitted: number | null }[]): number {
  return cards.reduce((sum, c) => (c.stage === "committed" ? sum + (c.amountCommitted ?? 0) : sum), 0);
}

/** Share of the target committed, as a ratio. Null when the round has no target. */
export function roundProgress(committed: number, target: number | null): number | null {
  if (target === null || target <= 0) return null;
  return committed / target;
}

export type StageSummary = { stage: RaiseStage; count: number; targeted: number };

/** Investors and targeted amounts per board column, in board order. */
export function pipelineByStage(cards: readonly { stage: RaiseStage; amountTargeted: number | null }[]): StageSummary[] {
  return RAISE_STAGES.map((stage) => {
    const inStage = cards.filter((c) => c.stage === stage);
    return { stage, count: inStage.length, targeted: inStage.reduce((sum, c) => sum + (c.amountTargeted ?? 0), 0) };
  });
}

export type RaiseKpis = { active: number; meetingOrLater: number; overdue: number };

/**
 * Active: still in play (not committed, not passed). Meeting or later: meetings, diligence,
 * term sheets and commitments. Overdue: investors not passed whose next step is past its due
 * date (a committed investor can still owe a signature or a wire).
 */
export function raiseKpis(cards: readonly { stage: RaiseStage; dueDate: string | null }[], today: string): RaiseKpis {
  let active = 0;
  let meetingOrLater = 0;
  let overdue = 0;
  for (const c of cards) {
    if (c.stage !== "committed" && c.stage !== "passed") active++;
    if (isMeetingOrLater(c.stage)) meetingOrLater++;
    if (c.stage !== "passed" && isOverdue(c.dueDate, today)) overdue++;
  }
  return { active, meetingOrLater, overdue };
}

export type StageTransition = { fromStage: RaiseStage | null; toStage: RaiseStage };

/** Furthest funnel stage a card has reached, from its current stage and its history. */
export function furthestFunnelIndex(current: RaiseStage, history: readonly StageTransition[]): number {
  let furthest = Math.max(0, funnelIndex(current));
  for (const e of history) {
    furthest = Math.max(furthest, funnelIndex(e.toStage));
    if (e.fromStage) furthest = Math.max(furthest, funnelIndex(e.fromStage));
  }
  return furthest;
}

export type StageConversion = {
  from: FunnelStage;
  to: FunnelStage;
  /** Investors that reached `from` (or further). */
  reached: number;
  /** Of those, investors that went on to `to` (or further). */
  advanced: number;
  /** advanced / reached, or null when nobody reached `from`. */
  rate: number | null;
};

/** Conversion between consecutive funnel stages, from each card's furthest stage. */
export function stageConversion(furthest: readonly number[]): StageConversion[] {
  return FUNNEL_STAGES.slice(0, -1).map((from, i) => {
    const reached = furthest.filter((f) => f >= i).length;
    const advanced = furthest.filter((f) => f >= i + 1).length;
    return { from, to: FUNNEL_STAGES[i + 1]!, reached, advanced, rate: reached > 0 ? advanced / reached : null };
  });
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Median days from first contact to first reply, over investors that replied. */
export function medianDaysToReply(
  cards: readonly { firstContactAt: Date | null; firstReplyAt: Date | null }[],
): number | null {
  const days: number[] = [];
  for (const c of cards) {
    if (!c.firstContactAt || !c.firstReplyAt) continue;
    const ms = c.firstReplyAt.getTime() - c.firstContactAt.getTime();
    if (ms >= 0) days.push(ms / DAY_MS);
  }
  return median(days);
}

export type SummaryCard = {
  id: string;
  stage: RaiseStage;
  amountTargeted: number | null;
  amountCommitted: number | null;
  dueDate: string | null;
  firstContactAt: Date | null;
  firstReplyAt: Date | null;
};

export type RoundSummary = {
  target: number | null;
  committed: number;
  progress: number | null;
  kpis: RaiseKpis;
  byStage: StageSummary[];
  conversion: StageConversion[];
  medianDaysToReply: number | null;
  /** Investors with both a first contact and a first reply, the base of the median. */
  replied: number;
};

/** Everything the round dashboard and the board report show, from one pass over the board. */
export function summariseRound(input: {
  target: number | null;
  cards: readonly SummaryCard[];
  history: ReadonlyMap<string, readonly StageTransition[]>;
  today: string;
}): RoundSummary {
  const committed = committedTotal(input.cards);
  return {
    target: input.target,
    committed,
    progress: roundProgress(committed, input.target),
    kpis: raiseKpis(input.cards, input.today),
    byStage: pipelineByStage(input.cards),
    conversion: stageConversion(input.cards.map((c) => furthestFunnelIndex(c.stage, input.history.get(c.id) ?? []))),
    medianDaysToReply: medianDaysToReply(input.cards),
    replied: input.cards.filter((c) => c.firstContactAt !== null && c.firstReplyAt !== null).length,
  };
}
