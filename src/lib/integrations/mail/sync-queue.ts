import "server-only";
import type { Tx } from "@/db";
import { sha256Hex } from "@/lib/crypto";
import { enqueueJob } from "@/lib/jobs/queue";

export const MAIL_SYNC_JOB = "mail.sync";
export const MAIL_SYNC_ALL_JOB = "mail.sync_all";

/** Queues a sync of one mailbox, at most one waiting or running per connection. */
export async function enqueueMailSync(connectionId: string, tx?: Tx): Promise<void> {
  await enqueueJob(MAIL_SYNC_JOB, { connectionId }, { dedupeKey: `${MAIL_SYNC_JOB}:${connectionId}`, tx });
}

/**
 * Queues the next round of a sync that stopped at its per-run limit. The key names the
 * position it resumes from, so it can be queued while the current round still runs and is
 * never queued twice for the same position.
 */
export async function enqueueMailSyncContinuation(connectionId: string, cursor: Record<string, string> | null): Promise<void> {
  const position = sha256Hex(JSON.stringify(cursor)).slice(0, 16);
  await enqueueJob(MAIL_SYNC_JOB, { connectionId }, { dedupeKey: `${MAIL_SYNC_JOB}:${connectionId}:${position}` });
}

/** For the cron: queues one sweep that queues a sync for every active mailbox. */
export async function enqueueMailSyncAll(): Promise<void> {
  await enqueueJob(MAIL_SYNC_ALL_JOB, {}, { dedupeKey: MAIL_SYNC_ALL_JOB });
}
