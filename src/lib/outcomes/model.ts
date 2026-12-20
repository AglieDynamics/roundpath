/**
 * Outcomes: what happened between a founder and an investor, kept as coarse facts so the
 * Matching Engine can learn who replies (layer 4, response) and who is active (layer 5,
 * intent). Pure; safe for client and server.
 *
 * Privacy model. An outcome row holds the investor, the kind, the source, and coarse features
 * of the company (stage, primary sector, country, a match score bucket), never a name, deck,
 * note or link to the record it came from; its hashes are keyed (keys.ts), so they cannot be
 * recomputed from known ids. Every aggregate that is used in ranking or shown, down to each
 * cell (a stage, a sector, a profile figure), must pass the evidence threshold: at least
 * MIN_EVIDENCE_OUTCOMES outcomes from at least MIN_EVIDENCE_PARTIES independent parties, people
 * on paid founder plans (parties.ts). Below it, the data stays in the outcomes table and the
 * investor is scored as if there were none. Only the scheduled rollup publishes outcomes, and
 * the profile shows bands rather than counts (bands.ts), so no one can watch a figure move
 * after their own change, or subtract their own outcomes, to read another party's activity.
 */
import type { outcomeKind, outcomeSource } from "@/db/schema/enums";
import type { CompanyStage } from "@/lib/taxonomy";

export type OutcomeKind = (typeof outcomeKind.enumValues)[number];
export type OutcomeSource = (typeof outcomeSource.enumValues)[number];

/** Fewest outcomes behind any aggregate that affects a ranking or is shown. */
export const MIN_EVIDENCE_OUTCOMES = 5;
/** Fewest independent parties (see parties.ts) those outcomes must come from. */
export const MIN_EVIDENCE_PARTIES = 3;

/** A contact with no reply after this many days is recorded as no reply. */
export const NO_REPLY_AFTER_DAYS = 30;

/** Intent looks at meetings and investments in this window. */
export const ACTIVITY_WINDOW_DAYS = 365;
/** Activity in this most recent part of the window counts in full; older activity counts half. */
export const RECENT_ACTIVITY_DAYS = 182;
/** "Active this quarter" looks at this many days. */
export const QUARTER_DAYS = 91;

/**
 * Reply rate assumed before RoundPath has data: the rule-based reply rate in the Matching
 * Engine's reference simulation (about 29%, rounded).
 */
export const DEFAULT_REPLY_RATE = 0.3;
/** The default rate counts as this many contacts when blended with the observed base rate. */
export const BASE_RATE_PRIOR_CONTACTS = 50;

/** Outcomes behind an aggregate, and the independent parties they come from. */
export type EvidenceCount = { outcomes: number; parties: number };

/** Whether an aggregate over these outcomes may affect a ranking or be shown. */
export function meetsEvidenceThreshold({ outcomes, parties }: EvidenceCount): boolean {
  return outcomes >= MIN_EVIDENCE_OUTCOMES && parties >= MIN_EVIDENCE_PARTIES;
}

/** An investor's contact outcomes: replies and no replies. */
export type ResponseEvidence = { contacts: number; replies: number; parties: number };

/** An investor's meetings and investments in the last ACTIVITY_WINDOW_DAYS. */
export type IntentEvidence = {
  events: number;
  parties: number;
  /** Events in the last RECENT_ACTIVITY_DAYS, a subset of `events`. */
  recentEvents: number;
  /** The last QUARTER_DAYS on their own pass the evidence threshold. */
  activeThisQuarter: boolean;
  /** Events by company stage, for stages whose events pass the evidence threshold on their own. */
  byStage: Partial<Record<CompanyStage, number>>;
  /** Events by the company's primary sector, for sectors that pass the threshold on their own. */
  bySector: Readonly<Record<string, number>>;
};

/** Published evidence for one investor; a layer is null until its evidence passes the threshold. */
export type InvestorEvidence = { response: ResponseEvidence | null; intent: IntentEvidence | null };

export type OutcomeEvidence = {
  /** Smoothed reply rate across every investor, the prior for each investor's own rate. */
  baseReplyRate: number;
  /** Investors with at least one published layer, by directory id. */
  investors: Readonly<Record<string, InvestorEvidence>>;
};

/**
 * Base reply rate: the observed rate across all contacts, blended with DEFAULT_REPLY_RATE
 * weighted as BASE_RATE_PRIOR_CONTACTS contacts, so a young platform starts at the default
 * and moves to what investors actually do as contacts are recorded.
 */
export function baseReplyRate(replies: number, contacts: number): number {
  return (replies + DEFAULT_REPLY_RATE * BASE_RATE_PRIOR_CONTACTS) / (contacts + BASE_RATE_PRIOR_CONTACTS);
}

/** A Beta prior with the given mean, worth `strength` observations. */
export type BetaPrior = { alpha: number; beta: number };

export function betaPrior(mean: number, strength: number): BetaPrior {
  return { alpha: mean * strength, beta: (1 - mean) * strength };
}

/** Posterior mean of a rate after `successes` in `trials`, under a Beta prior. */
export function posteriorMean(prior: BetaPrior, successes: number, trials: number): number {
  return (successes + prior.alpha) / (trials + prior.alpha + prior.beta);
}

/** Share of the posterior that rests on evidence rather than the prior: 0 with none, towards 1 with lots. */
export function evidenceConfidence(trials: number, priorStrength: number): number {
  return trials / (trials + priorStrength);
}

/** Match scores are stored in buckets of ten (0, 10, ... 100), never exactly. */
export function matchScoreBucket(score: number | null): number | null {
  if (score == null || !Number.isFinite(score)) return null;
  return Math.min(100, Math.max(0, Math.floor(score / 10) * 10));
}

const DAY_MS = 86_400_000;

/** Outcomes are dated to the day (UTC), which is all the time windows need. */
export function outcomeDay(at: Date): Date {
  return new Date(Math.floor(at.getTime() / DAY_MS) * DAY_MS);
}

export function addDays(at: Date, days: number): Date {
  return new Date(at.getTime() + days * DAY_MS);
}

/**
 * When the next rollup is due: the start of the UTC day after the last one ran, or now before
 * the first. Outcomes are published at most once a day, however often the jobs cron runs, so
 * a change shows up among a day's worth of others rather than minutes after it was made.
 */
export function nextRollupAt(lastRunAt: Date | null, now: Date): Date {
  return lastRunAt ? addDays(outcomeDay(lastRunAt), 1) : now;
}
