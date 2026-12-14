/**
 * The investor profile's figures, published as bands. Pure; safe for client and server.
 *
 * A figure is shown only when its own outcomes pass the evidence threshold, and then only as
 * a band ("5–9", "10–24", "25+"), never an exact count: someone who knows their own outcomes
 * could otherwise subtract them from a published count and read off what another party
 * recorded. investor_stats stores each figure's band floor, or 0 when it may not be shown, so
 * the table never holds an exact count either.
 */
import { DASH, integer } from "@/lib/format";
import { meetsEvidenceThreshold, MIN_EVIDENCE_OUTCOMES, type EvidenceCount, type OutcomeKind } from "./model";

/** The profile's figures, in display order; investor_stats has a column for each. */
export const ACTIVITY_STATS = ["intros", "replies", "meetings", "passes", "investments"] as const;
export type ActivityStat = (typeof ACTIVITY_STATS)[number];

/** The outcome kinds each figure counts: an intro is any contact, answered or not. */
export const ACTIVITY_STAT_KINDS: Record<ActivityStat, readonly OutcomeKind[]> = {
  intros: ["reply", "no_reply"],
  replies: ["reply"],
  meetings: ["meeting"],
  passes: ["pass"],
  investments: ["investment"],
};

/** A record with a value for every figure. */
function eachStat<T>(value: (stat: ActivityStat) => T): Record<ActivityStat, T> {
  return {
    intros: value("intros"),
    replies: value("replies"),
    meetings: value("meetings"),
    passes: value("passes"),
    investments: value("investments"),
  };
}

/** Lower bounds of the bands. The first is the evidence threshold, so no band starts below it. */
export const COUNT_BAND_FLOORS = [MIN_EVIDENCE_OUTCOMES, 10, 25] as const;

/** A band of counts from `min` to `max`, inclusive; the top band has no `max`. */
export type CountBand = { min: number; max: number | null };

/** The band a count falls in, or null below the first band. */
export function countBand(count: number): CountBand | null {
  const min = COUNT_BAND_FLOORS.findLast((floor) => count >= floor);
  if (min === undefined) return null;
  const next = COUNT_BAND_FLOORS.find((floor) => floor > min);
  return { min, max: next === undefined ? null : next - 1 };
}

/** "5–9", or "25+" for the top band. */
export function bandText({ min, max }: CountBand): string {
  return max === null ? `${integer(min)}+` : `${integer(min)}${DASH}${integer(max)}`;
}

/** Outcomes of one kind from one party (null: a contributor that is not a party). */
export type OutcomeGroup = { kind: OutcomeKind; party: string | null; outcomes: number };

/** Each figure's outcomes and the distinct parties behind them, from an investor's outcome groups. */
export function tallyActivity(groups: readonly OutcomeGroup[]): Record<ActivityStat, EvidenceCount> {
  return eachStat((stat) => {
    const kinds = new Set(ACTIVITY_STAT_KINDS[stat]);
    const counted = groups.filter((g) => kinds.has(g.kind));
    const parties = new Set(counted.flatMap((g) => (g.party === null ? [] : [g.party])));
    return { outcomes: counted.reduce((sum, g) => sum + g.outcomes, 0), parties: parties.size };
  });
}

/** investor_stats values: each figure's band floor, or 0 when it may not be shown. */
export type PublishedStats = Record<ActivityStat, number>;

function publishedFloor(count: EvidenceCount): number {
  if (!meetsEvidenceThreshold(count)) return 0;
  return countBand(count.outcomes)?.min ?? 0;
}

/** The investor_stats row for a tally, or null when no figure may be shown. */
export function publishedStats(tally: Record<ActivityStat, EvidenceCount>): PublishedStats | null {
  const stats = eachStat((stat) => publishedFloor(tally[stat]));
  return ACTIVITY_STATS.some((stat) => stats[stat] > 0) ? stats : null;
}

/** What the profile shows for each figure: its band, or null when it may not be shown. */
export type InvestorActivity = Record<ActivityStat, CountBand | null>;

/** An investor_stats row as bands. Any stored value is banded again, so no exact count can show. */
export function investorActivity(stats: PublishedStats): InvestorActivity {
  return eachStat((stat) => countBand(stats[stat]));
}
