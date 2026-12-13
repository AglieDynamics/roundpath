import "server-only";
import { lookup } from "node:dns/promises";
import { and, count, desc, eq } from "drizzle-orm";
import type { z } from "zod";
import { getDb } from "@/db";
import { webhookDeliveries, webhookEndpoints } from "@/db/schema";
import { auditAs, type Actor } from "@/lib/api/actor";
import { OutboundError, checkOutboundUrl, outboundAddressAllowed } from "@/lib/api/safe-fetch";
import { encrypt } from "@/lib/crypto";
import { giveUpAtFor } from "./backoff";
import { enqueueDelivery } from "./deliver";
import type { endpointInputSchema } from "./endpoint-input";
import { WEBHOOK_EVENTS, type WebhookEvent } from "./events";
import { newSigningSecret } from "./signing";

/** Endpoint management shared by the settings page and the API. Every query is scoped to one workspace. */

export const MAX_ENDPOINTS = 10;

export type EndpointSummary = {
  id: string;
  url: string;
  events: WebhookEvent[];
  active: boolean;
  createdAt: Date;
};

/** Raised for problems the person can fix; the message is safe to show. */
export class EndpointProblem extends Error {
  readonly field: "url" | "events" | null;
  constructor(message: string, field: "url" | "events" | null = null) {
    super(message);
    this.name = "EndpointProblem";
    this.field = field;
  }
}

function toEvents(values: readonly string[]): WebhookEvent[] {
  return WEBHOOK_EVENTS.filter((event) => values.includes(event));
}

function summary(row: typeof webhookEndpoints.$inferSelect): EndpointSummary {
  return { id: row.id, url: row.url, events: toEvents(row.events), active: row.active, createdAt: row.createdAt };
}

/** Checks a URL as deliveries will: https, public host, and its name resolves to public addresses. */
async function checkEndpointUrl(raw: string): Promise<string> {
  let url: URL;
  try {
    url = checkOutboundUrl(raw);
  } catch (error) {
    if (error instanceof OutboundError) throw new EndpointProblem(error.message, "url");
    throw error;
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  // A name that doesn't resolve is reported to the person rather than thrown.
  const addresses = await lookup(host, { all: true }).catch(() => []);
  if (addresses.length === 0) throw new EndpointProblem(`${host} doesn’t resolve. Check the address.`, "url");
  if (!addresses.every((a) => outboundAddressAllowed(a.address))) {
    throw new EndpointProblem(`${host} resolves to a private or reserved address. Use a public https URL.`, "url");
  }
  return url.toString();
}

export async function listEndpoints(workspaceId: string): Promise<EndpointSummary[]> {
  const rows = await getDb()
    .select()
    .from(webhookEndpoints)
    .where(eq(webhookEndpoints.workspaceId, workspaceId))
    .orderBy(desc(webhookEndpoints.createdAt));
  return rows.map(summary);
}

/** Adds an endpoint and returns its signing secret. The secret is shown once and stored encrypted. */
export async function createEndpoint(
  workspaceId: string,
  input: z.output<typeof endpointInputSchema>,
  actor: Actor,
): Promise<{ endpoint: EndpointSummary; secret: string }> {
  const url = await checkEndpointUrl(input.url);
  const db = getDb();
  const [existing] = await db.select({ n: count() }).from(webhookEndpoints).where(eq(webhookEndpoints.workspaceId, workspaceId));
  if ((existing?.n ?? 0) >= MAX_ENDPOINTS) {
    throw new EndpointProblem(`You can have up to ${MAX_ENDPOINTS} endpoints. Delete one you no longer use first.`);
  }
  const secret = newSigningSecret();
  const endpoint = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(webhookEndpoints)
      .values({
        workspaceId,
        url,
        events: input.events,
        secretEncrypted: encrypt(secret),
        createdBy: actor.actorType === "user" ? actor.actorId : null,
      })
      .returning();
    if (!row) throw new Error("Endpoint insert returned no row");
    await auditAs(
      actor,
      { workspaceId, action: "webhook_endpoint.create", targetType: "webhook_endpoint", targetId: row.id, meta: { url, events: input.events } },
      tx,
    );
    return row;
  });
  return { endpoint: summary(endpoint), secret };
}

/** Replaces the signing secret; deliveries sign with the new one from now on. Returns it once. */
export async function rotateEndpointSecret(workspaceId: string, id: string, actor: Actor): Promise<string | null> {
  const secret = newSigningSecret();
  const updated = await getDb().transaction(async (tx) => {
    const [row] = await tx
      .update(webhookEndpoints)
      .set({ secretEncrypted: encrypt(secret) })
      .where(and(eq(webhookEndpoints.id, id), eq(webhookEndpoints.workspaceId, workspaceId)))
      .returning({ id: webhookEndpoints.id });
    if (row) await auditAs(actor, { workspaceId, action: "webhook_endpoint.rotate_secret", targetType: "webhook_endpoint", targetId: id }, tx);
    return row;
  });
  return updated ? secret : null;
}

/** Turns an endpoint on or off. Off stops new and pending deliveries. */
export async function setEndpointActive(workspaceId: string, id: string, active: boolean, actor: Actor): Promise<boolean> {
  return getDb().transaction(async (tx) => {
    const [row] = await tx
      .update(webhookEndpoints)
      .set({ active })
      .where(and(eq(webhookEndpoints.id, id), eq(webhookEndpoints.workspaceId, workspaceId)))
      .returning({ id: webhookEndpoints.id });
    if (row) {
      await auditAs(
        actor,
        { workspaceId, action: active ? "webhook_endpoint.enable" : "webhook_endpoint.disable", targetType: "webhook_endpoint", targetId: id },
        tx,
      );
    }
    return Boolean(row);
  });
}

/** Deletes an endpoint and its delivery history. */
export async function deleteEndpoint(workspaceId: string, id: string, actor: Actor): Promise<boolean> {
  return getDb().transaction(async (tx) => {
    const [row] = await tx
      .delete(webhookEndpoints)
      .where(and(eq(webhookEndpoints.id, id), eq(webhookEndpoints.workspaceId, workspaceId)))
      .returning({ id: webhookEndpoints.id, url: webhookEndpoints.url });
    if (row) {
      await auditAs(actor, { workspaceId, action: "webhook_endpoint.delete", targetType: "webhook_endpoint", targetId: id, meta: { url: row.url } }, tx);
    }
    return Boolean(row);
  });
}

export type DeliverySummary = {
  id: string;
  endpointId: string;
  endpointUrl: string;
  event: string;
  status: "pending" | "succeeded" | "failed";
  attempts: number;
  responseStatus: number | null;
  responseSnippet: string | null;
  nextAttemptAt: Date;
  createdAt: Date;
  deliveredAt: Date | null;
};

/** The workspace's most recent deliveries across its endpoints, newest first. */
export async function listRecentDeliveries(workspaceId: string, limit = 50): Promise<DeliverySummary[]> {
  return getDb()
    .select({
      id: webhookDeliveries.id,
      endpointId: webhookDeliveries.endpointId,
      endpointUrl: webhookEndpoints.url,
      event: webhookDeliveries.event,
      status: webhookDeliveries.status,
      attempts: webhookDeliveries.attempts,
      responseStatus: webhookDeliveries.responseStatus,
      responseSnippet: webhookDeliveries.responseSnippet,
      nextAttemptAt: webhookDeliveries.nextAttemptAt,
      createdAt: webhookDeliveries.createdAt,
      deliveredAt: webhookDeliveries.deliveredAt,
    })
    .from(webhookDeliveries)
    .innerJoin(webhookEndpoints, eq(webhookEndpoints.id, webhookDeliveries.endpointId))
    .where(eq(webhookEndpoints.workspaceId, workspaceId))
    .orderBy(desc(webhookDeliveries.createdAt))
    .limit(limit);
}

/** Sends a past event again as a new delivery to the same endpoint, with a fresh 24-hour retry window. */
export async function resendDelivery(workspaceId: string, deliveryId: string, actor: Actor): Promise<boolean> {
  const db = getDb();
  const [original] = await db
    .select({ delivery: webhookDeliveries, active: webhookEndpoints.active })
    .from(webhookDeliveries)
    .innerJoin(webhookEndpoints, eq(webhookEndpoints.id, webhookDeliveries.endpointId))
    .where(and(eq(webhookDeliveries.id, deliveryId), eq(webhookEndpoints.workspaceId, workspaceId)))
    .limit(1);
  if (!original) return false;
  if (!original.active) throw new EndpointProblem("Turn the endpoint on before resending to it.");
  const now = new Date();
  const created = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(webhookDeliveries)
      .values({
        endpointId: original.delivery.endpointId,
        event: original.delivery.event,
        payload: original.delivery.payload,
        nextAttemptAt: now,
        giveUpAt: giveUpAtFor(now),
      })
      .returning({ id: webhookDeliveries.id });
    if (!row) throw new Error("Delivery insert returned no row");
    await auditAs(
      actor,
      { workspaceId, action: "webhook_delivery.resend", targetType: "webhook_delivery", targetId: row.id, meta: { resentFrom: deliveryId } },
      tx,
    );
    return row;
  });
  await enqueueDelivery(created.id, 0, now);
  return true;
}
