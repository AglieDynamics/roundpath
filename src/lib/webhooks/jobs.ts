import "server-only";
import { z } from "zod";
import type { JobRegistry } from "@/lib/jobs/queue";
import { WEBHOOK_DELIVER_JOB, deliverWebhook } from "./deliver";

const deliverPayload = z.object({ deliveryId: z.uuid() });

/** Webhook background work: one job per delivery attempt. */
export const webhookJobHandlers: JobRegistry = {
  [WEBHOOK_DELIVER_JOB]: async (payload) => {
    await deliverWebhook(deliverPayload.parse(payload).deliveryId);
  },
};
