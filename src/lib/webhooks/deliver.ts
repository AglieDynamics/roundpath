import "server-only";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { webhookDeliveries, webhookEndpoints } from "@/db/schema";
import { OutboundError, safeRequest } from "@/lib/api/safe-fetch";
import { decrypt } from "@/lib/crypto";
import { enqueueJob } from "@/lib/jobs/queue";
import { DELIVERY_TIMEOUT_MS, RESPONSE_SNIPPET_CHARS, isSuccessStatus, nextAttemptAt } from "./backoff";
import { DELIVERY_HEADER, EVENT_HEADER, SIGNATURE_HEADER, signatureHeader } from "./signing";

export const WEBHOOK_DELIVER_JOB = "webhooks.deliver";

/** Queues one attempt. The attempt number is in the dedupe key, so a retry can be queued while the current attempt's job is still running. */
export async function enqueueDelivery(deliveryId: string, attempt: number, runAt: Date): Promise<void> {
  await enqueueJob(WEBHOOK_DELIVER_JOB, { deliveryId }, { runAt, dedupeKey: `${WEBHOOK_DELIVER_JOB}:${deliveryId}:${attempt}` });
}

function snippet(body: Buffer): string {
  return body
    .toString("utf8")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .slice(0, RESPONSE_SNIPPET_CHARS);
}

/**
 * Makes one delivery attempt: POSTs the signed event with a 10-second timeout, records the
 * receiver's status and the start of its response, and on failure schedules the next attempt
 * until 24 hours have passed. HTTP failures are expected and never throw; the job queue only
 * retries when this code itself fails (e.g. the database is down).
 */
export async function deliverWebhook(deliveryId: string): Promise<void> {
  const db = getDb();
  const [row] = await db
    .select({ delivery: webhookDeliveries, endpoint: webhookEndpoints })
    .from(webhookDeliveries)
    .innerJoin(webhookEndpoints, eq(webhookEndpoints.id, webhookDeliveries.endpointId))
    .where(eq(webhookDeliveries.id, deliveryId))
    .limit(1);
  if (!row || row.delivery.status !== "pending") return;
  const { delivery, endpoint } = row;
  const attempts = delivery.attempts + 1;
  const sameAttempt = and(eq(webhookDeliveries.id, delivery.id), eq(webhookDeliveries.attempts, delivery.attempts));

  if (!endpoint.active) {
    await db
      .update(webhookDeliveries)
      .set({ status: "failed", responseSnippet: "Not sent: the endpoint was turned off." })
      .where(sameAttempt);
    return;
  }

  const body = JSON.stringify(delivery.payload);
  const timestamp = Math.floor(Date.now() / 1000);
  let status: number | null = null;
  let response: string;
  try {
    const result = await safeRequest(endpoint.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        [SIGNATURE_HEADER]: signatureHeader(decrypt(endpoint.secretEncrypted), timestamp, body),
        [EVENT_HEADER]: delivery.event,
        [DELIVERY_HEADER]: delivery.id,
      },
      body,
      timeoutMs: DELIVERY_TIMEOUT_MS,
      maxResponseBytes: RESPONSE_SNIPPET_CHARS * 4,
      overflow: "truncate",
      maxRedirects: 0,
    });
    status = result.status;
    response = snippet(result.body);
  } catch (error) {
    if (!(error instanceof OutboundError)) throw error;
    response = error.message;
  }

  const now = new Date();
  if (status !== null && isSuccessStatus(status)) {
    await db
      .update(webhookDeliveries)
      .set({ status: "succeeded", attempts, responseStatus: status, responseSnippet: response, deliveredAt: now })
      .where(sameAttempt);
    return;
  }
  const next = nextAttemptAt(attempts, now, delivery.giveUpAt);
  const [updated] = await db
    .update(webhookDeliveries)
    .set({
      status: next ? "pending" : "failed",
      attempts,
      responseStatus: status,
      responseSnippet: response,
      nextAttemptAt: next ?? delivery.nextAttemptAt,
    })
    .where(sameAttempt)
    .returning({ id: webhookDeliveries.id });
  if (updated && next) await enqueueDelivery(delivery.id, attempts, next);
}
