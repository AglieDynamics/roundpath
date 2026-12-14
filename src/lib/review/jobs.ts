import "server-only";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { auditEvents, evaluationOrders, reviewGates, staffMembers, user } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { sha256Hex } from "@/lib/crypto";
import { env } from "@/lib/env";
import { absoluteUrl } from "@/lib/http";
import { enqueueJob, type JobPayload, type JobRegistry } from "@/lib/jobs/queue";
import { alertKey, alertsToSend, allGates, IN_REVIEW_STATES, slaAlertEmail, type AlertState, type SlaAlertItem } from "./console";
import { openGate, type GateState } from "./rules";

const SLA_CHECK = "review.sla_check";
/** Audit action that records an SLA alert as sent, with meta { state }. */
const SLA_ALERT = "review.sla_alert";

const blankGate = (gate: GateState["gate"]): GateState & { assigneeName: string | null } => ({
  gate,
  status: "pending",
  assigneeId: null,
  signedBy: null,
  assigneeName: null,
});

function isAlertState(value: string | null): value is AlertState {
  return value === "due_soon" || value === "late";
}

/**
 * Emails every active review lead the Premium orders that are now due within 24 hours or
 * late. Each order is alerted once per state: the alert is recorded as an audit event, and
 * orders with an event for their current state are skipped. Paused orders are not alerted.
 */
async function checkSla(payload: JobPayload): Promise<void> {
  z.object({}).parse(payload);
  const db = getDb();
  const now = new Date();
  const rows = await db
    .select({
      id: evaluationOrders.id,
      workspaceId: evaluationOrders.workspaceId,
      companyName: evaluationOrders.companyName,
      promisedAt: evaluationOrders.promisedAt,
      pausedMs: evaluationOrders.pausedMs,
      clockPausedAt: evaluationOrders.clockPausedAt,
    })
    .from(evaluationOrders)
    .where(and(eq(evaluationOrders.tier, "premium"), inArray(evaluationOrders.state, [...IN_REVIEW_STATES]), isNotNull(evaluationOrders.promisedAt)));
  if (rows.length === 0) return;

  const orders = rows.map((o) => ({ ...o, clock: { promisedAt: o.promisedAt, pausedMs: o.pausedMs, clockPausedAt: o.clockPausedAt } }));
  const sentRows = await db
    .select({ orderId: auditEvents.targetId, state: sql<string | null>`${auditEvents.meta}->>'state'` })
    .from(auditEvents)
    .where(
      and(
        eq(auditEvents.action, SLA_ALERT),
        eq(auditEvents.targetType, "evaluation_order"),
        inArray(
          auditEvents.targetId,
          orders.map((o) => o.id),
        ),
      ),
    );
  const sent = new Set(sentRows.flatMap((r) => (r.orderId && isAlertState(r.state) ? [alertKey(r.orderId, r.state)] : [])));
  const due = alertsToSend(orders, sent, now);
  if (due.length === 0) return;

  const [leads, gateRows] = await Promise.all([
    db
      .select({ userId: staffMembers.userId, email: user.email })
      .from(staffMembers)
      .innerJoin(user, eq(user.id, staffMembers.userId))
      .where(and(eq(staffMembers.active, true), eq(staffMembers.isLead, true))),
    db
      .select({
        orderId: reviewGates.orderId,
        gate: reviewGates.gate,
        status: reviewGates.status,
        assigneeId: reviewGates.assigneeId,
        signedBy: reviewGates.signedBy,
        assigneeName: user.name,
      })
      .from(reviewGates)
      .leftJoin(user, eq(user.id, reviewGates.assigneeId))
      .where(
        inArray(
          reviewGates.orderId,
          due.map((o) => o.id),
        ),
      ),
  ]);
  // Without a lead nobody would read it; leave it unrecorded so the first lead added gets it.
  if (leads.length === 0) return;

  const items: SlaAlertItem[] = due.map((order) => {
    const gates = allGates(
      gateRows.filter((g) => g.orderId === order.id),
      blankGate,
    );
    const gate = openGate(gates);
    return {
      company: order.companyName,
      state: order.state,
      promise: order.promise,
      gate,
      assigneeName: gates.find((g) => g.gate === gate)?.assigneeName ?? null,
      url: absoluteUrl(`/review/orders/${order.id}`, env.APP_URL),
    };
  });
  const { subject, text } = slaAlertEmail(items);
  const batch = sha256Hex(
    due
      .map((o) => alertKey(o.id, o.state))
      .sort()
      .join(","),
  ).slice(0, 16);
  // The emails and the records that stop them repeating land together or not at all.
  await db.transaction(async (tx) => {
    for (const lead of leads) {
      await enqueueJob("email.send", { to: lead.email, subject, text }, { dedupeKey: `${SLA_ALERT}:${lead.userId}:${batch}`, tx });
    }
    for (const order of due) {
      await recordAudit(
        {
          workspaceId: order.workspaceId,
          actorType: "system",
          action: SLA_ALERT,
          targetType: "evaluation_order",
          targetId: order.id,
          meta: { state: order.state, promise: order.promise.toISOString(), leads: leads.length },
        },
        tx,
      );
    }
  });
}

export const reviewJobHandlers: JobRegistry = {
  [SLA_CHECK]: checkSla,
};

/** Queues an SLA check for the cron; a check already waiting to run isn't queued twice. */
export async function enqueueSlaCheck(): Promise<void> {
  await enqueueJob(SLA_CHECK, {}, { dedupeKey: SLA_CHECK });
}
