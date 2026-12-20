import "server-only";
import { z } from "zod";
import type { Tx } from "@/db";
import { enqueueJob, type JobRegistry } from "@/lib/jobs/queue";
import { deleteObject } from "@/lib/storage";

/**
 * Deleting the stored files of deleted workspaces. The deletion queues the jobs in its own
 * transaction, so they exist exactly when the rows are gone, and the job queue retries a
 * failed batch with backoff. Deleting a key that is already gone succeeds in S3, so a retry
 * may safely repeat the keys a previous attempt deleted.
 */

export const STORAGE_DELETE_JOB = "storage.delete_objects";

/** Keys per job: small enough for one run to finish well inside the queue's lock. */
const KEYS_PER_JOB = 200;
/** Deletes in flight at once. */
const PARALLEL_DELETES = 8;
/** A storage outage can last a while: the last retry comes about four hours after the first try. */
const MAX_ATTEMPTS = 8;

const payloadSchema = z.object({ keys: z.array(z.string().min(1)).min(1).max(KEYS_PER_JOB) });

/** Queues the deletes of these objects in the caller's transaction. Returns how many jobs were queued. */
export async function enqueueStorageDeletes(tx: Tx, keys: readonly string[]): Promise<number> {
  let jobs = 0;
  for (let i = 0; i < keys.length; i += KEYS_PER_JOB) {
    await enqueueJob(STORAGE_DELETE_JOB, { keys: keys.slice(i, i + KEYS_PER_JOB) }, { tx, maxAttempts: MAX_ATTEMPTS });
    jobs += 1;
  }
  return jobs;
}

/** Deletes every key, then fails the job if any delete failed, so the queue retries the batch. */
async function deleteObjects(keys: readonly string[]): Promise<void> {
  let failed = 0;
  let firstError: unknown = null;
  for (let i = 0; i < keys.length; i += PARALLEL_DELETES) {
    const results = await Promise.allSettled(keys.slice(i, i + PARALLEL_DELETES).map((key) => deleteObject(key)));
    for (const result of results) {
      if (result.status === "fulfilled") continue;
      failed += 1;
      firstError ??= result.reason;
    }
  }
  if (failed > 0) throw new Error(`${failed} of ${keys.length} stored objects were not deleted`, { cause: firstError });
}

/** Storage cleanup after account and workspace deletion. */
export const accountJobHandlers: JobRegistry = {
  [STORAGE_DELETE_JOB]: async (payload) => {
    await deleteObjects(payloadSchema.parse(payload).keys);
  },
};
