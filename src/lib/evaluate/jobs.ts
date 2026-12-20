import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { jobs } from "@/db/schema";
import { afterEvaluationDraft } from "@/lib/intake/scoring";
import type { JobPayload, JobRegistry } from "@/lib/jobs/queue";
import { draftJobKey, EVALUATION_DRAFT_JOB } from "./draft-job";
import { draftEvaluation, DraftNotNeeded, EvaluationDraftFailed, failDraftAfterRetries } from "./pipeline";

const draftPayload = z.object({ orderId: z.uuid() });
/** A draft can outlast the queue's 5-minute claim, so the running job renews it every minute. */
const LEASE_MINUTES = 5;
const LEASE_RENEW_MS = 60_000;

/** Keeps the running job claimed while the draft takes longer than one lease. Returns the stop function. */
function holdLease(key: string): () => void {
  const timer = setInterval(() => {
    getDb()
      .update(jobs)
      .set({ lockedUntil: sql`now() + make_interval(mins => ${LEASE_MINUTES})` })
      .where(and(eq(jobs.dedupeKey, key), eq(jobs.status, "running")))
      .catch((error: unknown) => console.error(`Could not renew the lease on job ${key}`, error));
  }, LEASE_RENEW_MS);
  return () => clearInterval(timer);
}

async function isLastAttempt(key: string): Promise<boolean> {
  const [job] = await getDb()
    .select({ attempts: jobs.attempts, maxAttempts: jobs.maxAttempts })
    .from(jobs)
    .where(and(eq(jobs.dedupeKey, key), eq(jobs.status, "running")))
    .limit(1);
  return job !== undefined && job.attempts >= job.maxAttempts;
}

async function runDraft(payload: JobPayload): Promise<void> {
  const { orderId } = draftPayload.parse(payload);
  const key = draftJobKey(orderId);
  const stopLease = holdLease(key);
  try {
    await draftEvaluation(orderId);
  } catch (error) {
    // Withdrawn, or a Premium order not paid yet: there is nothing to draft.
    if (error instanceof DraftNotNeeded) return;
    // The order already says why it failed; running again would fail the same way.
    if (error instanceof EvaluationDraftFailed) {
      await afterEvaluationDraft(orderId);
      return;
    }
    // Transient errors retry; on the last attempt the founder sees a failed order with a retry.
    if (await isLastAttempt(key)) {
      await failDraftAfterRetries(orderId);
      await afterEvaluationDraft(orderId);
    }
    throw error;
  } finally {
    stopLease();
  }
  // An order made for a pitch application now marks that application scored.
  await afterEvaluationDraft(orderId);
}

export const evaluationJobHandlers: JobRegistry = {
  [EVALUATION_DRAFT_JOB]: runDraft,
};
