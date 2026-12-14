import "server-only";
import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import type { Tx } from "@/db";
import { investorStats, outcomes } from "@/db/schema";
import { CONTRIBUTOR_SEPARATOR, type OutcomeRow } from "./dedupe";
import { publishedStats, type OutcomeKind } from "./model";

/** Rows or ids per statement, well under Postgres' parameter limit. */
const BATCH_SIZE = 500;

export function batches<T>(items: readonly T[], size = BATCH_SIZE): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** The contributor part of an outcome's dedupe hash (see dedupe.ts); null for a hash without one. */
export const outcomeContributor = sql<string | null>`case when strpos(${outcomes.dedupeHash}, ${CONTRIBUTOR_SEPARATOR}) > 1
  then split_part(${outcomes.dedupeHash}, ${CONTRIBUTOR_SEPARATOR}, 1) end`;

/** Outcomes of one kind, for use in an aggregate select. */
export function countOfKind(kind: OutcomeKind) {
  return sql<number>`(count(*) filter (where ${eq(outcomes.kind, kind)}))::int`;
}

function insertValues(row: OutcomeRow): typeof outcomes.$inferInsert {
  return {
    investorId: row.investorId,
    kind: row.kind,
    source: row.source,
    stage: row.stage,
    sector: row.sector,
    country: row.country,
    matchScore: row.matchScore,
    dedupeHash: row.dedupeHash,
    createdAt: row.createdAt,
  };
}

async function insertRows(tx: Tx, rows: readonly OutcomeRow[], changed: Set<string>): Promise<void> {
  for (const batch of batches(rows)) {
    const inserted = await tx
      .insert(outcomes)
      .values(batch.map(insertValues))
      .onConflictDoNothing({ target: outcomes.dedupeHash })
      .returning({ investorId: outcomes.investorId });
    for (const row of inserted) changed.add(row.investorId);
  }
}

/**
 * Records outcome rows idempotently: each dedupe hash is written once, a reply removes the
 * same record's earlier no reply, and a no reply is skipped when the record already has a
 * reply. Returns the investors whose outcomes changed.
 */
export async function recordOutcomes(tx: Tx, rows: readonly OutcomeRow[]): Promise<Set<string>> {
  const changed = new Set<string>();
  const noReplies = rows.filter((r) => r.kind === "no_reply");
  await insertRows(
    tx,
    rows.filter((r) => r.kind !== "no_reply"),
    changed,
  );

  const answered = rows.flatMap((r) => (r.kind === "reply" && r.pairedHash ? [r.pairedHash] : []));
  for (const batch of batches(answered)) {
    const removed = await tx.delete(outcomes).where(inArray(outcomes.dedupeHash, batch)).returning({ investorId: outcomes.investorId });
    for (const row of removed) changed.add(row.investorId);
  }

  const replyHashes = noReplies.flatMap((r) => (r.pairedHash ? [r.pairedHash] : []));
  const replied = new Set<string>();
  for (const batch of batches(replyHashes)) {
    const found = await tx.select({ hash: outcomes.dedupeHash }).from(outcomes).where(inArray(outcomes.dedupeHash, batch));
    for (const row of found) replied.add(row.hash);
  }
  await insertRows(
    tx,
    noReplies.filter((r) => !r.pairedHash || !replied.has(r.pairedHash)),
    changed,
  );
  return changed;
}

/**
 * Recomputes investor_stats from the outcomes table for these investors. A row is kept only
 * for investors whose outcomes pass the evidence threshold; the rest have none, so the table
 * only ever holds counts that may be shown.
 */
export async function refreshInvestorStats(tx: Tx, investorIds: Iterable<string>, now: Date): Promise<void> {
  for (const batch of batches([...new Set(investorIds)])) {
    const tallies = await tx
      .select({
        investorId: outcomes.investorId,
        total: sql<number>`count(*)::int`,
        workspaces: sql<number>`count(distinct ${outcomeContributor})::int`,
        replies: countOfKind("reply"),
        noReplies: countOfKind("no_reply"),
        meetings: countOfKind("meeting"),
        passes: countOfKind("pass"),
        investments: countOfKind("investment"),
      })
      .from(outcomes)
      .where(inArray(outcomes.investorId, batch))
      .groupBy(outcomes.investorId);

    const published = tallies.flatMap((tally) => {
      const stats = publishedStats(tally);
      return stats ? [{ investorId: tally.investorId, ...stats, updatedAt: now }] : [];
    });
    if (published.length > 0) {
      await tx
        .insert(investorStats)
        .values(published)
        .onConflictDoUpdate({
          target: investorStats.investorId,
          set: {
            intros: sql`excluded.intros`,
            replies: sql`excluded.replies`,
            meetings: sql`excluded.meetings`,
            passes: sql`excluded.passes`,
            investments: sql`excluded.investments`,
            updatedAt: now,
          },
        });
    }
    const publishedIds = published.map((p) => p.investorId);
    await tx
      .delete(investorStats)
      .where(
        and(
          inArray(investorStats.investorId, batch),
          publishedIds.length > 0 ? notInArray(investorStats.investorId, publishedIds) : undefined,
        ),
      );
  }
}
