import "server-only";
import { enqueueJob } from "@/lib/jobs/queue";

/**
 * Queueing the AI draft for an evaluation order. Kept apart from the job handler so callers
 * (founder orders, inbound application scoring) can queue a draft without importing the pipeline.
 */

export const EVALUATION_DRAFT_JOB = "evaluation.draft";

/** Retries on transient API errors: after 2, 4 and 8 minutes, inside the 30-minute draft target. */
export const DRAFT_ATTEMPTS = 4;

export function draftJobKey(orderId: string): string {
  return `${EVALUATION_DRAFT_JOB}:${orderId}`;
}

/** Queues the AI draft for an order. Enqueueing again while one is queued or running does nothing. */
export async function enqueueEvaluationDraft(orderId: string): Promise<void> {
  await enqueueJob(EVALUATION_DRAFT_JOB, { orderId }, { dedupeKey: draftJobKey(orderId), maxAttempts: DRAFT_ATTEMPTS });
}
