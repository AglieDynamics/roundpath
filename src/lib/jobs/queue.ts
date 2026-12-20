import "server-only";
import { eq, sql } from "drizzle-orm";
import { after } from "next/server";
import { getDb, type Tx } from "@/db";
import { jobs } from "@/db/schema";

export type JobPayload = Record<string, unknown>;
export type JobHandler = (payload: JobPayload) => Promise<void>;
export type JobRegistry = Record<string, JobHandler>;

type EnqueueOptions = {
  runAt?: Date;
  /** While a job with this key is queued or running, enqueueing it again does nothing. */
  dedupeKey?: string;
  maxAttempts?: number;
  /** Queues the job inside this transaction, so it exists only if the transaction commits. */
  tx?: Tx;
};

/**
 * Queues durable background work. Due jobs start right after the current response
 * (`after`); the cron sweep picks up anything scheduled for later or left behind.
 */
export async function enqueueJob(type: string, payload: JobPayload, opts: EnqueueOptions = {}): Promise<void> {
  await (opts.tx ?? getDb())
    .insert(jobs)
    .values({
      type,
      payload,
      runAt: opts.runAt ?? new Date(),
      dedupeKey: opts.dedupeKey,
      maxAttempts: opts.maxAttempts ?? 5,
    })
    .onConflictDoNothing();
  if (!opts.runAt || opts.runAt <= new Date()) {
    after(async () => {
      const { runDueJobs } = await import("./runner");
      await runDueJobs();
    });
  }
}

const LOCK_MINUTES = 5;

/** Claims up to `limit` due jobs, including ones whose worker died mid-run. */
export async function claimDueJobs(limit: number): Promise<(typeof jobs.$inferSelect)[]> {
  const result = await getDb().execute<typeof jobs.$inferSelect>(sql`
    update ${jobs} set
      status = 'running',
      attempts = ${jobs.attempts} + 1,
      locked_until = now() + make_interval(mins => ${LOCK_MINUTES})
    where ${jobs.id} in (
      select id from ${jobs}
      where (status = 'queued' and run_at <= now())
         or (status = 'running' and locked_until < now())
      order by run_at
      limit ${limit}
      for update skip locked
    )
    returning id, type, payload, status, run_at as "runAt", attempts, max_attempts as "maxAttempts",
      locked_until as "lockedUntil", last_error as "lastError", dedupe_key as "dedupeKey",
      created_at as "createdAt", finished_at as "finishedAt"`);
  return [...result];
}

/** Runs claimed jobs. Failures retry with exponential backoff until maxAttempts. */
export async function runJobs(claimed: (typeof jobs.$inferSelect)[], registry: JobRegistry): Promise<{ done: number; failed: number }> {
  const db = getDb();
  let done = 0;
  let failed = 0;
  for (const job of claimed) {
    const handler = registry[job.type];
    try {
      if (!handler) throw new Error(`No handler registered for job type "${job.type}"`);
      await handler(job.payload);
      await db.update(jobs).set({ status: "done", finishedAt: new Date(), lockedUntil: null }).where(eq(jobs.id, job.id));
      done++;
    } catch (error) {
      failed++;
      const message = error instanceof Error ? error.message : String(error);
      const exhausted = job.attempts >= job.maxAttempts;
      await db
        .update(jobs)
        .set({
          status: exhausted ? "failed" : "queued",
          lastError: message.slice(0, 2000),
          lockedUntil: null,
          runAt: exhausted ? job.runAt : new Date(Date.now() + 2 ** job.attempts * 60_000),
          finishedAt: exhausted ? new Date() : null,
        })
        .where(eq(jobs.id, job.id));
    }
  }
  return { done, failed };
}
