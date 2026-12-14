import "server-only";
import { and, eq, max } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { jobs } from "@/db/schema";
import { enqueueJob, type JobPayload, type JobRegistry } from "@/lib/jobs/queue";
import { nextRollupAt } from "./model";
import { rollupOutcomes } from "./rollup";

const OUTCOME_ROLLUP_JOB = "outcomes.rollup";

/**
 * Each run re-reads records changed this long before the previous successful run was due, so
 * a change committed while that run was reading is picked up. Re-reading is harmless:
 * recording is idempotent.
 */
const ROLLUP_OVERLAP_MS = 15 * 60_000;

/**
 * When the last successful rollup was due to run, or null before the first one. A job starts
 * at or after its run time, so it read its sources after this moment.
 */
async function lastRollupRunAt(): Promise<Date | null> {
  const [row] = await getDb()
    .select({ at: max(jobs.runAt) })
    .from(jobs)
    .where(and(eq(jobs.type, OUTCOME_ROLLUP_JOB), eq(jobs.status, "done")));
  return row?.at ?? null;
}

/**
 * The scheduled rollup (queued by the jobs cron): incremental after the first run, which
 * rebuilds from every source record, as does any run that finds stale hashes.
 */
async function rollup(payload: JobPayload): Promise<void> {
  z.object({}).parse(payload);
  const last = await lastRollupRunAt();
  await rollupOutcomes({ since: last ? new Date(last.getTime() - ROLLUP_OVERLAP_MS) : null, now: new Date() });
}

export const outcomeJobHandlers: JobRegistry = {
  [OUTCOME_ROLLUP_JOB]: rollup,
};

/**
 * Queues the next rollup, due on the next UTC day after the last one (see nextRollupAt),
 * unless one is already queued or running. Safe to call on every cron tick, however often.
 */
export async function enqueueOutcomeRollup(): Promise<void> {
  const runAt = nextRollupAt(await lastRollupRunAt(), new Date());
  await enqueueJob(OUTCOME_ROLLUP_JOB, {}, { dedupeKey: OUTCOME_ROLLUP_JOB, runAt });
}
