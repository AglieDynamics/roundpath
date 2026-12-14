import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { evaluationOrders } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { getStripe } from "@/lib/billing/stripe";
import { moneyExact } from "@/lib/format";
import { emitApplicationScored } from "@/lib/intake/scoring";
import type { JobPayload, JobRegistry } from "@/lib/jobs/queue";
import { lateRefundCents, LATE_REFUND_SHARE } from "@/lib/review/rules";
import type { OrderRow } from "./orders";
import { isInvestorReview } from "./premium";
import { emailOrderTeam } from "./premium-orders";
import { PREMIUM_DUPLICATE_REFUND_JOB, PREMIUM_REFUND_JOB, PREMIUM_UNAPPLIED_REFUND_JOB, refundPayment } from "./premium-payment";

/** Queued by the reviewer console when G6 is signed and the order is released. */
export const PREMIUM_RELEASED_JOB = "premium.released";

export const LATE_REFUND_REASON = `Released after the delivery promise; ${Math.round(LATE_REFUND_SHARE * 100)}% of the price refunded.`;

const orderPayload = z.object({ orderId: z.uuid() });
const duplicatePayload = z.object({ orderId: z.uuid(), paymentIntentId: z.string().startsWith("pi_") });
const unappliedPayload = z.object({ paymentIntentId: z.string().startsWith("pi_"), orderId: z.uuid().nullable(), workspaceId: z.uuid().nullable() });

/** `subject` names what is refunded, e.g. "evaluation order <id>". */
function requireStripe(subject: string) {
  const stripe = getStripe();
  if (!stripe) throw new Error(`Stripe isn't configured, so the refund for ${subject} waits until it is`);
  return stripe;
}

const money = (cents: number, currency: string) => moneyExact(cents / 100, currency);

/** The "report released" email, stating the late refund when there is one. */
function releasedEmail(order: Pick<OrderRow, "id" | "companyName" | "currency" | "source" | "applicationId">, refundCents: number) {
  const refundLine =
    refundCents > 0
      ? [
          "",
          `It was released after the date we promised, so we’re refunding ${Math.round(LATE_REFUND_SHARE * 100)}% of the price (${money(refundCents, order.currency)} plus any VAT on it) to the card that paid. It arrives in 5 to 10 business days.`,
        ]
      : [];
  if (isInvestorReview(order)) {
    return {
      subject: `The Premium review of ${order.companyName} is released`,
      lines: [
        "RoundPath reviewers checked the scorecard of this inbound application and signed it through all six review gates.",
        "Open the application to read the signed scorecard, the reviewers’ signatures and the partner’s recommendation. It stays with your team.",
        ...refundLine,
        "",
        "Open the application:",
      ],
      dedupeKey: `premium.released:${order.id}`,
    };
  }
  return {
    subject: `Your Premium evaluation of ${order.companyName} is released`,
    lines: [
      "Your report is checked and signed through all six review gates.",
      "Open it to read the scorecard, the reviewers’ signatures and recommendation, and the memo. You choose which investors see it.",
      ...refundLine,
      "",
      "Open the report:",
    ],
    dedupeKey: `premium.released:${order.id}`,
  };
}

/** A review an investor requested is announced like the scorecard: application.scored, with the review in it. */
async function announceRelease(order: OrderRow): Promise<void> {
  if (isInvestorReview(order) && order.applicationId) await emitApplicationScored(order.workspaceId, order.applicationId);
}

/**
 * After release: works out the late refund (a quarter of the price when the report came
 * after its promise), queues the email to the workspace owners and the member who ordered
 * saying the signed report is ready (with that refund, if any), then issues the refund. A
 * late refund is recorded on the order in the same transaction that queues the email, so a
 * retry after a Stripe failure retries only the refund (found again in Stripe if it went
 * through) and never emails twice. A review an investor requested on an application also
 * sends the application.scored webhook with the signed review: before the email, or after a
 * late refund went through.
 */
async function onReleased(payload: JobPayload): Promise<void> {
  const { orderId } = orderPayload.parse(payload);
  const db = getDb();
  const [order] = await db
    .select()
    .from(evaluationOrders)
    .where(and(eq(evaluationOrders.id, orderId), eq(evaluationOrders.tier, "premium"), inArray(evaluationOrders.state, ["released", "shared"])))
    .limit(1);
  if (!order?.releasedAt) throw new Error(`Evaluation order ${orderId} isn't a released Premium order`);

  const paymentIntentId = order.stripePaymentIntentId;
  const late = paymentIntentId
    ? lateRefundCents(order.priceCents, order.releasedAt, {
        promisedAt: order.promisedAt,
        pausedMs: order.pausedMs,
        clockPausedAt: order.clockPausedAt,
      })
    : 0;
  const email = releasedEmail(order, late);
  if (!paymentIntentId || late === 0) {
    // Announced before the email: a retry may repeat a webhook, which receivers expect, but not an email.
    await announceRelease(order);
    await emailOrderTeam(order, email);
    return;
  }

  if (order.refundCents === 0) {
    await db.transaction(async (tx) => {
      const claimed = await tx
        .update(evaluationOrders)
        .set({ refundCents: late, refundReason: LATE_REFUND_REASON })
        .where(and(eq(evaluationOrders.id, order.id), eq(evaluationOrders.refundCents, 0)))
        .returning({ id: evaluationOrders.id });
      if (claimed.length === 0) return;
      await recordAudit(
        {
          workspaceId: order.workspaceId,
          actorType: "system",
          action: "evaluation_order.late_refund",
          targetType: "evaluation_order",
          targetId: order.id,
          meta: { refundCents: late, promisedAt: order.promisedAt?.toISOString(), pausedMs: order.pausedMs, releasedAt: order.releasedAt?.toISOString() },
        },
        tx,
      );
      await emailOrderTeam(order, email, tx);
    });
  }
  // Also on a retry after the order recorded it: Stripe finds the refund already made.
  await refundPayment(requireStripe(`evaluation order ${order.id}`), {
    orderId: order.id,
    paymentIntentId,
    kind: "late_delivery",
    share: late / order.priceCents,
  });
  await announceRelease(order);
}

/** The refund a withdrawn order records: in full before G1 is signed, half after, or in full when paid after cancelling. */
async function onRefund(payload: JobPayload): Promise<void> {
  const { orderId } = orderPayload.parse(payload);
  const [order] = await getDb()
    .select()
    .from(evaluationOrders)
    .where(and(eq(evaluationOrders.id, orderId), eq(evaluationOrders.tier, "premium"), eq(evaluationOrders.state, "withdrawn")))
    .limit(1);
  if (!order || order.refundCents === 0 || !order.stripePaymentIntentId || order.priceCents === 0) return;
  const { refund, created } = await refundPayment(requireStripe(`evaluation order ${order.id}`), {
    orderId: order.id,
    paymentIntentId: order.stripePaymentIntentId,
    kind: "withdrawal",
    share: order.refundCents / order.priceCents,
  });
  if (!created) return;
  await recordAudit({
    workspaceId: order.workspaceId,
    actorType: "system",
    action: "evaluation_order.refund",
    targetType: "evaluation_order",
    targetId: order.id,
    meta: { refundId: refund.id, amountCents: refund.amount, kind: "withdrawal" },
  });
}

/** Refunds a second payment taken for an order that was already paid. */
async function onDuplicateRefund(payload: JobPayload): Promise<void> {
  const { orderId, paymentIntentId } = duplicatePayload.parse(payload);
  const [order] = await getDb()
    .select({ id: evaluationOrders.id, workspaceId: evaluationOrders.workspaceId, paymentIntentId: evaluationOrders.stripePaymentIntentId })
    .from(evaluationOrders)
    .where(eq(evaluationOrders.id, orderId))
    .limit(1);
  if (!order || order.paymentIntentId === paymentIntentId) return;
  const { refund, created } = await refundPayment(requireStripe(`evaluation order ${order.id}`), {
    orderId: order.id,
    paymentIntentId,
    kind: "duplicate_payment",
    share: 1,
  });
  if (!created) return;
  await recordAudit({
    workspaceId: order.workspaceId,
    actorType: "system",
    action: "evaluation_order.refund",
    targetType: "evaluation_order",
    targetId: order.id,
    meta: { refundId: refund.id, amountCents: refund.amount, kind: "duplicate_payment", paymentIntentId },
  });
}

/** Refunds in full money captured for a checkout that couldn't be applied to its order. */
async function onUnappliedRefund(payload: JobPayload): Promise<void> {
  const { paymentIntentId, orderId, workspaceId } = unappliedPayload.parse(payload);
  const { refund, created } = await refundPayment(requireStripe(`payment ${paymentIntentId}`), {
    orderId,
    paymentIntentId,
    kind: "unapplied_payment",
    share: 1,
  });
  if (!created) return;
  await recordAudit({
    workspaceId,
    actorType: "system",
    action: "evaluation_order.refund",
    targetType: orderId ? "evaluation_order" : undefined,
    targetId: orderId ?? undefined,
    meta: { refundId: refund.id, amountCents: refund.amount, kind: "unapplied_payment", paymentIntentId },
  });
}

export const premiumJobHandlers: JobRegistry = {
  [PREMIUM_RELEASED_JOB]: onReleased,
  [PREMIUM_REFUND_JOB]: onRefund,
  [PREMIUM_DUPLICATE_REFUND_JOB]: onDuplicateRefund,
  [PREMIUM_UNAPPLIED_REFUND_JOB]: onUnappliedRefund,
};
