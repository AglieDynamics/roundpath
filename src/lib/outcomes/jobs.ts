import "server-only";
import { and, eq, max } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { jobs } from "@/db/schema";
import { enqueueJob, type JobPayload, type JobRegistry } from "@/lib/jobs/queue";
import { rollupOutcomes } from "./rollup";

const OUTCOME_ROLLUP_JOB = "outcomes.rollup";

/**
 * Each run re-reads records changed this long before the previous successful run was queued,
 * so a change committed while that run was reading is picked up. Re-reading is harmless:
 * recording is idempotent.
 */
const ROLLUP_OVERLAP_MS = 15 * 60_000;

/** When the last successful rollup was queued, or null before the first one. */
async function lastRollupQueuedAt(): Promise<Date | null> {
  const [row] = await getDb()
    .select({ at: max(jobs.createdAt) })
    .from(jobs)
    .where(and(eq(jobs.type, OUTCOME_ROLLUP_JOB), eq(jobs.status, "done")));
  return row?.at ?? null;
}

/** Incremental after the first run, which reads every source record. */
async function rollup(payload: JobPayload): Promise<void> {
  z.object({}).parse(payload);
  const last = await lastRollupQueuedAt();
  await rollupOutcomes({ since: last ? new Date(last.getTime() - ROLLUP_OVERLAP_MS) : null, now: new Date() });
}

export const outcomeJobHandlers: JobRegistry = {
  [OUTCOME_ROLLUP_JOB]: rollup,
};

/** Queues a rollup unless one is already queued or running. Safe to call on every cron tick. */
export async function enqueueOutcomeRollup(): Promise<void> {
  await enqueueJob(OUTCOME_ROLLUP_JOB, {}, { dedupeKey: OUTCOME_ROLLUP_JOB });
}
