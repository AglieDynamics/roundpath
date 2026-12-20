import "server-only";
import { and, inArray, notLike } from "drizzle-orm";
import { getDb, type Tx } from "@/db";
import { investorStats, outcomes } from "@/db/schema";
import { dedupeHashPrefix, outcomeRows } from "./dedupe";
import type { OutcomeKey } from "./keys";
import { batches, holdOutcomes, publishHeldOutcomes, publishInvestorStats, publishOutcomes } from "./record";
import { outcomeKey } from "./server-key";
import { ROLLUP_SOURCES, investorSideOutcomes, raiseCardOutcomes, type SourceOutcomes } from "./sources";

export type RollupResult = {
  /** A rebuild replaced every outcome; an incremental run read what changed since the last one. */
  mode: "rebuild" | "incremental";
  /** Source records read. */
  records: number;
  /** Investors whose published outcomes changed. */
  investors: number;
};

function rowsOf(key: OutcomeKey, sources: readonly SourceOutcomes[]) {
  return sources.flatMap((s) => outcomeRows(key, s.record, s.derived));
}

/**
 * Whether any outcome's dedupe hash was made without this key: by an earlier version, whose
 * hashes were unkeyed (some without a contributor, which double-counted), or under a rotated
 * APP_ENCRYPTION_KEY. Such rows never match a hash recorded now, so they need a rebuild.
 */
async function hasStaleOutcomes(key: OutcomeKey): Promise<boolean> {
  const [row] = await getDb()
    .select({ id: outcomes.id })
    .from(outcomes)
    .where(and(inArray(outcomes.source, [...ROLLUP_SOURCES]), notLike(outcomes.dedupeHash, `${dedupeHashPrefix(key)}%`)))
    .limit(1);
  return row !== undefined;
}

/**
 * Replaces every outcome the rollup produces with one rebuilt from the sources, and republishes
 * investor_stats, in one transaction: either all of it lands or none.
 */
async function rebuildOutcomes(key: OutcomeKey, now: Date): Promise<RollupResult> {
  return getDb().transaction(async (tx) => {
    await tx.delete(outcomes).where(inArray(outcomes.source, [...ROLLUP_SOURCES]));
    const all = { kind: "all" } as const;
    const sources = [...(await raiseCardOutcomes(tx, all, now)), ...(await investorSideOutcomes(tx, all, now))];
    const changed = await publishOutcomes(tx, rowsOf(key, sources));
    const withStats = await tx.select({ id: investorStats.investorId }).from(investorStats);
    await publishInvestorStats(tx, [...changed, ...withStats.map((r) => r.id)], now);
    return { mode: "rebuild", records: sources.length, investors: changed.size };
  });
}

/** Publishes the outcomes of records changed since `since`, then the stats of investors they moved. */
async function publishChanges(key: OutcomeKey, since: Date, now: Date): Promise<RollupResult> {
  const db = getDb();
  const scope = { kind: "changed", since } as const;
  const [cards, investorSide] = await Promise.all([raiseCardOutcomes(db, scope, now), investorSideOutcomes(db, scope, now)]);
  const sources = [...cards, ...investorSide];
  const changed = new Set<string>();
  for (const batch of batches(sources)) {
    const ids = await db.transaction((tx) => publishOutcomes(tx, rowsOf(key, batch)));
    for (const id of ids) changed.add(id);
  }
  await db.transaction(async (tx) => {
    for (const id of await publishHeldOutcomes(tx)) changed.add(id);
    await publishInvestorStats(tx, changed, now);
  });
  return { mode: "incremental", records: sources.length, investors: changed.size };
}

/**
 * The scheduled rollup, the only place outcomes are published: it records what every source
 * has earned, publishes it to Match and recomputes investor_stats. The first run, and any run
 * that finds rows hashed without the current key, rebuilds everything; otherwise only records
 * changed since `since` (or reaching the no-reply mark) are read. Idempotent: running it again
 * publishes nothing new.
 */
export async function rollupOutcomes({ since, now }: { since: Date | null; now: Date }): Promise<RollupResult> {
  const key = outcomeKey();
  if (since === null || (await hasStaleOutcomes(key))) return rebuildOutcomes(key, now);
  return publishChanges(key, since, now);
}

/**
 * Records a board card's outcomes inside the transaction that moved it, held back until the
 * next rollup publishes them, so a stage change shows in no one else's Match or profile at once.
 */
export async function holdRaiseCardOutcomes(tx: Tx, raiseInvestorId: string, now: Date): Promise<void> {
  const sources = await raiseCardOutcomes(tx, { kind: "cards", ids: [raiseInvestorId] }, now);
  await holdOutcomes(tx, rowsOf(outcomeKey(), sources));
}
