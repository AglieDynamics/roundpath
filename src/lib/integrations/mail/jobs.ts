import "server-only";
import { z } from "zod";
import type { JobRegistry } from "@/lib/jobs/queue";
import { queueAllMailboxSyncs, syncMailbox } from "./sync";
import { MAIL_SYNC_ALL_JOB, MAIL_SYNC_JOB } from "./sync-queue";

const syncPayload = z.object({ connectionId: z.uuid() });
const sweepPayload = z.object({});

/** Outreach sync from Gmail and Outlook: one mailbox per job, and the sweep that queues them all. */
export const mailJobHandlers: JobRegistry = {
  [MAIL_SYNC_JOB]: async (payload) => {
    await syncMailbox(syncPayload.parse(payload).connectionId);
  },
  [MAIL_SYNC_ALL_JOB]: async (payload) => {
    sweepPayload.parse(payload);
    await queueAllMailboxSyncs();
  },
};
