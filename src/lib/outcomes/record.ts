import "server-only";
import { and, eq, inArray, isNotNull, isNull, notInArray, sql, type SQL } from "drizzle-orm";
import type { Tx } from "@/db";
import { investorStats, outcomes } from "@/db/schema";
import { publishedStats, tallyActivity, type OutcomeGroup } from "./bands";
import { UNCOUNTED_CONTRIBUTOR, type OutcomeRow } from "./dedupe";
import type { OutcomeKind } from "./model";

/**
 * Writing outcome rows and publishing them. A row is published once it has a contributor key:
 * only published rows feed Match (evidence.ts) and investor_stats. The scheduled rollup is the
 * only publisher; a stage change records its card's rows held back (no contributor key), so
 * nothing anyone else sees moves at the moment someone changes their own board.
 */

/** Rows or ids per statement, well under Postgres' parameter limit. */
const BATCH_SIZE = 500;

export function batches<T>(items: readonly T[], size = BATCH_SIZE): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Rows the rollup has published. */
export const publishedOutcome = isNotNull(outcomes.contributorKey);

/** The party behind a published outcome's contributor key; null for an uncounted contributor. */
function partyOf(contributorKey: string): string | null {
  return contributorKey === UNCOUNTED_CONTRIBUTOR ? null : contributorKey;
}

/** A published outcome's party as its contributor key; null for an uncounted contributor. */
const partyKey = sql`nullif(${outcomes.contributorKey}, ${UNCOUNTED_CONTRIBUTOR})`;

/** Distinct parties behind a group of outcomes, for use in an aggregate select. */
export const partyCount = sql<number>`count(distinct ${partyKey})::int`;

/** Distinct parties behind the outcomes of a group that meet `condition`. */
export function partyCountWhere(condition: SQL) {
  return sql<number>`(count(distinct ${partyKey}) filter (where ${condition}))::int`;
}

/** Outcomes of one kind, for use in an aggregate select. */
export function countOfKind(kind: OutcomeKind) {
  return sql<number>`(count(*) filter (where ${eq(outcomes.kind, kind)}))::int`;
}

type RecordMode = "publish" | "hold";

function insertValues(row: OutcomeRow, mode: RecordMode): typeof outcomes.$inferInsert {
  return {
    investorId: row.investorId,
    kind: row.kind,
    source: row.source,
    stage: row.stage,
    sector: row.sector,
    country: row.country,
    matchScore: row.matchScore,
    dedupeHash: row.dedupeHash,
    contributorKey: mode === "publish" ? row.contributorKey : null,
    createdAt: row.createdAt,
  };
}

/**
 * Inserts rows once per dedupe hash. Publishing also publishes a held row and refreshes a
 * published row's contributor key, which changes when its workspace starts or stops counting
 * as a party; holding leaves an existing row as it is. Adds the investors whose published
 * rows changed to `changed`.
 */
async function insertRows(tx: Tx, rows: readonly OutcomeRow[], mode: RecordMode, changed: Set<string>): Promise<void> {
  for (const batch of batches(rows)) {
    const insert = tx.insert(outcomes).values(batch.map((row) => insertValues(row, mode)));
    if (mode === "hold") {
      await insert.onConflictDoNothing({ target: outcomes.dedupeHash });
      continue;
    }
    const written = await insert
      .onConflictDoUpdate({
        target: outcomes.dedupeHash,
        set: { contributorKey: sql`excluded.contributor_key` },
        setWhere: sql`${outcomes.contributorKey} is distinct from excluded.contributor_key`,
      })
      .returning({ investorId: outcomes.investorId });
    for (const row of written) changed.add(row.investorId);
  }
}

/** The hashes among `hashes` that are already recorded, published or held. */
async function recordedHashes(tx: Tx, hashes: readonly string[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (const batch of batches(hashes)) {
    const rows = await tx.select({ hash: outcomes.dedupeHash }).from(outcomes).where(inArray(outcomes.dedupeHash, batch));
    for (const row of rows) found.add(row.hash);
  }
  return found;
}

async function recordRows(tx: Tx, rows: readonly OutcomeRow[], mode: RecordMode): Promise<Set<string>> {
  const changed = new Set<string>();
  const noReplies = rows.filter((r) => r.kind === "no_reply");
  await insertRows(
    tx,
    rows.filter((r) => r.kind !== "no_reply"),
    mode,
    changed,
  );

  // A published reply replaces the record's no reply; a held one waits to be published, so
  // the contacts behind Match's response layer only change when the rollup runs.
  if (mode === "publish") {
    const answered = rows.flatMap((r) => (r.kind === "reply" && r.pairedHash ? [r.pairedHash] : []));
    for (const batch of batches(answered)) {
      const removed = await tx.delete(outcomes).where(inArray(outcomes.dedupeHash, batch)).returning({ investorId: outcomes.investorId });
      for (const row of removed) changed.add(row.investorId);
    }
  }

  const replied = await recordedHashes(
    tx,
    noReplies.flatMap((r) => (r.pairedHash ? [r.pairedHash] : [])),
  );
  await insertRows(
    tx,
    noReplies.filter((r) => !r.pairedHash || !replied.has(r.pairedHash)),
    mode,
    changed,
  );
  return changed;
}

/**
 * Records and publishes rows idempotently (the rollup): each dedupe hash is written once, a
 * reply removes the same record's no reply, and a no reply is skipped when the record already
 * has a reply. Returns the investors whose published outcomes changed.
 */
export function publishOutcomes(tx: Tx, rows: readonly OutcomeRow[]): Promise<Set<string>> {
  return recordRows(tx, rows, "publish");
}

/** Records rows held back from publication (a stage change); the next rollup publishes them. */
export async function holdOutcomes(tx: Tx, rows: readonly OutcomeRow[]): Promise<void> {
  await recordRows(tx, rows, "hold");
}

/**
 * Publishes the rows still held after the rollup re-read every changed record: rows whose card
 * was deleted or unlinked after the stage change that recorded them. Their party can no longer
 * be read, so they count as outcomes but not towards any party. Returns their investors.
 */
export async function publishHeldOutcomes(tx: Tx): Promise<Set<string>> {
  const published = await tx
    .update(outcomes)
    .set({ contributorKey: UNCOUNTED_CONTRIBUTOR })
    .where(isNull(outcomes.contributorKey))
    .returning({ investorId: outcomes.investorId });
  return new Set(published.map((row) => row.investorId));
}

/**
 * Recomputes investor_stats from the published outcomes of these investors. A row is kept only
 * for investors with at least one figure that may be shown, holding band floors (bands.ts), so
 * the table only ever holds what the profile may show.
 */
export async function publishInvestorStats(tx: Tx, investorIds: Iterable<string>, now: Date): Promise<void> {
  for (const batch of batches([...new Set(investorIds)])) {
    const rows = await tx
      .select({
        investorId: outcomes.investorId,
        kind: outcomes.kind,
        // Only published rows are read, so the key is never null.
        contributorKey: sql<string>`${outcomes.contributorKey}`,
        outcomes: sql<number>`count(*)::int`,
      })
      .from(outcomes)
      .where(and(publishedOutcome, inArray(outcomes.investorId, batch)))
      .groupBy(outcomes.investorId, outcomes.kind, outcomes.contributorKey);

    const byInvestor = new Map<string, OutcomeGroup[]>();
    for (const row of rows) {
      const group: OutcomeGroup = { kind: row.kind, party: partyOf(row.contributorKey), outcomes: row.outcomes };
      const groups = byInvestor.get(row.investorId);
      if (groups) groups.push(group);
      else byInvestor.set(row.investorId, [group]);
    }
    const published = [...byInvestor].flatMap(([investorId, investorGroups]) => {
      const stats = publishedStats(tallyActivity(investorGroups));
      return stats ? [{ investorId, ...stats, updatedAt: now }] : [];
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
