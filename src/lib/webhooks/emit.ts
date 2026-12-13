import "server-only";
import { and, arrayContains, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { webhookDeliveries, webhookEndpoints, workspaces } from "@/db/schema";
import { giveUpAtFor } from "./backoff";
import { enqueueDelivery } from "./deliver";
import type { WebhookEvent } from "./events";

/** The JSON body every delivery carries. `livemode` is false for sandbox workspaces. */
export type WebhookPayload = {
  id: string;
  type: WebhookEvent;
  createdAt: string;
  livemode: boolean;
  data: Record<string, unknown>;
};

/**
 * Queues a delivery of the event to every active endpoint in the workspace subscribed to it.
 * Each delivery is signed and sent by the "webhooks.deliver" job, then retried for 24 hours.
 */
export async function emitWebhookEvent(workspaceId: string, event: WebhookEvent, data: Record<string, unknown>): Promise<void> {
  const db = getDb();
  const endpoints = await db
    .select({ id: webhookEndpoints.id })
    .from(webhookEndpoints)
    .where(
      and(
        eq(webhookEndpoints.workspaceId, workspaceId),
        eq(webhookEndpoints.active, true),
        arrayContains(webhookEndpoints.events, [event]),
      ),
    );
  if (endpoints.length === 0) return;

  const [workspace] = await db.select({ sandboxOf: workspaces.sandboxOf }).from(workspaces).where(eq(workspaces.id, workspaceId)).limit(1);
  const now = new Date();
  const payload: WebhookPayload = {
    id: `evt_${crypto.randomUUID().replaceAll("-", "")}`,
    type: event,
    createdAt: now.toISOString(),
    livemode: !workspace?.sandboxOf,
    data,
  };
  const rows = await db
    .insert(webhookDeliveries)
    .values(endpoints.map((endpoint) => ({ endpointId: endpoint.id, event, payload, nextAttemptAt: now, giveUpAt: giveUpAtFor(now) })))
    .returning({ id: webhookDeliveries.id });
  for (const row of rows) await enqueueDelivery(row.id, 0, now);
}
