import "server-only";
import { getDb, type Tx } from "@/db";
import { investorStats, outcomes } from "@/db/schema";
import { outcomeRows } from "./dedupe";
import { batches, recordOutcomes, refreshInvestorStats } from "./record";
import { investorSideOutcomes, raiseCardOutcomes, type SourceOutcomes } from "./sources";

export type RollupResult = {
  /** Source records read. */
  records: number;
  /** Investors whose outcomes changed. */
  investors: number;
};

async function recordAll(sources: readonly SourceOutcomes[]): Promise<Set<string>> {
  const changed = new Set<string>();
  for (const batch of batches(sources)) {
    const ids = await getDb().transaction((tx) => recordOutcomes(tx, batch.flatMap((s) => outcomeRows(s.record, s.derived))));
    for (const id of ids) changed.add(id);
  }
  return changed;
}

/** Every investor that has outcomes or a stats row, for a full recompute. */
async function investorsWithStatsOrOutcomes(): Promise<Set<string>> {
  const db = getDb();
  const [withOutcomes, withStats] = await Promise.all([
    db.selectDistinct({ id: outcomes.investorId }).from(outcomes),
    db.select({ id: investorStats.investorId }).from(investorStats),
  ]);
  return new Set([...withOutcomes, ...withStats].map((r) => r.id));
}

/**
 * Records the outcomes every source has earned and recomputes investor_stats. With `since`,
 * only records changed since then (or reaching the no-reply mark) are read and only investors
 * whose outcomes changed are recomputed; without it, everything is. Idempotent: running it
 * again records nothing new.
 */
export async function rollupOutcomes({ since, now }: { since: Date | null; now: Date }): Promise<RollupResult> {
  const scope = since ? ({ kind: "changed", since } as const) : ({ kind: "all" } as const);
  const [cards, investorSide] = await Promise.all([raiseCardOutcomes(getDb(), scope, now), investorSideOutcomes(getDb(), scope, now)]);
  const changed = await recordAll([...cards, ...investorSide]);
  const refresh = since ? changed : await investorsWithStatsOrOutcomes();
  await getDb().transaction((tx) => refreshInvestorStats(tx, refresh, now));
  return { records: cards.length + investorSide.length, investors: changed.size };
}

/**
 * Records a board card's outcomes inside the transaction that changed it, and refreshes its
 * investor's stats, so a stage change counts at once rather than at the next rollup.
 */
export async function syncRaiseCardOutcomes(tx: Tx, raiseInvestorId: string, now: Date): Promise<void> {
  const sources = await raiseCardOutcomes(tx, { kind: "cards", ids: [raiseInvestorId] }, now);
  const changed = await recordOutcomes(
    tx,
    sources.flatMap((s) => outcomeRows(s.record, s.derived)),
  );
  await refreshInvestorStats(tx, changed, now);
}
