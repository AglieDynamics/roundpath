import "server-only";
import { claimDueJobs, runJobs } from "./queue";
import { jobRegistry } from "./registry";

/** Claims and runs due jobs in batches until none are left or the batch cap is reached. */
export async function runDueJobs(maxBatches = 5, batchSize = 20): Promise<{ done: number; failed: number }> {
  const total = { done: 0, failed: 0 };
  for (let i = 0; i < maxBatches; i++) {
    const claimed = await claimDueJobs(batchSize);
    if (claimed.length === 0) break;
    const r = await runJobs(claimed, jobRegistry);
    total.done += r.done;
    total.failed += r.failed;
  }
  return total;
}
