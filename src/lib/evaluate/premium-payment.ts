import "server-only";
import { and, eq } from "drizzle-orm";
import type Stripe from "stripe";
import { getDb, type Tx } from "@/db";
import { applications, evaluationOrders } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { getStripe, stripeTaxActive } from "@/lib/billing/stripe";
import { ensureStripeCustomer } from "@/lib/billing/subscriptions";
import { env } from "@/lib/env";
import { moneyExact } from "@/lib/format";
import { absoluteUrl } from "@/lib/http";
import { enqueueJob } from "@/lib/jobs/queue";
import { canWithdraw, promisedAtFor, resumeClock } from "@/lib/review/rules";
import { COMPANY_STAGE_LABEL } from "@/lib/taxonomy";
import { enqueueEvaluationDraft } from "./draft-job";
import type { OrderRow } from "./orders";
import { awaitingPayment, isInvestorReview, orderPagePath, promiseText, withdrawalTerms, type WithdrawalTerms } from "./premium";
import { PREMIUM_PAYMENT_KIND, type CapturedPayment, type PremiumPayment } from "./premium-checkout";
import { emailOrderTeam, gateRows, isG1Signed } from "./premium-orders";

/**
 * Premium orders are paid by card through Stripe Checkout: mode "payment", VAT by Stripe Tax
 * when it is active. Founders pay for their own evaluation; investors pay for a review of an
 * inbound application's scorecard, from the application page. The signed webhook is the only
 * thing that marks an order paid; only then is the AI draft queued. Refunds (withdrawal, late
 * delivery, a duplicate payment, a payment that can't be applied to its order) run as jobs so
 * a Stripe hiccup is retried, and each is issued at most once.
 */

export const PREMIUM_REFUND_JOB = "premium.refund";
export const PREMIUM_DUPLICATE_REFUND_JOB = "premium.refund_duplicate";
export const PREMIUM_UNAPPLIED_REFUND_JOB = "premium.refund_unapplied";

export const PAID_AFTER_CANCEL_REASON = "Paid after the order was cancelled; refunded in full.";

type CheckoutInput = {
  order: OrderRow;
  workspace: { id: string; name: string; slug: string };
  /** The paying member's email, for the workspace's Stripe customer on its first payment. */
  email: string;
};

function orderUrl(slug: string, order: OrderRow, query: string): string {
  return absoluteUrl(`${orderPagePath(slug, order)}${query}`, env.APP_URL);
}

/** What the Checkout line item calls the order: the founder's evaluation, or the investor's review of an application. */
function lineItem(order: OrderRow): { name: string; description: string } {
  const terms = `Six review gates signed by named reviewers, delivered within ${promiseText(order.stage)}.`;
  return isInvestorReview(order)
    ? { name: `Premium review: ${order.companyName}`, description: `Inbound application, ${COMPANY_STAGE_LABEL[order.stage]} round. ${terms}` }
    : { name: `Premium evaluation: ${order.companyName}`, description: `${COMPANY_STAGE_LABEL[order.stage]} round. ${terms}` };
}

async function createCheckout(stripe: Stripe, tx: Tx, { order, workspace, email }: CheckoutInput): Promise<string> {
  const [customer, taxActive] = await Promise.all([ensureStripeCustomer(stripe, workspace, email), stripeTaxActive(stripe)]);
  const metadata = { kind: PREMIUM_PAYMENT_KIND, orderId: order.id, workspaceId: workspace.id };
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    // Card only. This API version replaced `payment_method_types` with this filter.
    allowed_payment_method_types: ["card"],
    customer,
    client_reference_id: workspace.id,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: order.currency.toLowerCase(),
          unit_amount: order.priceCents,
          tax_behavior: "exclusive",
          product_data: lineItem(order),
        },
      },
    ],
    automatic_tax: { enabled: taxActive },
    customer_update: { address: "auto", name: "auto" },
    tax_id_collection: { enabled: true },
    invoice_creation: { enabled: true, invoice_data: { metadata } },
    metadata,
    payment_intent_data: { metadata },
    success_url: orderUrl(workspace.slug, order, "?payment=success"),
    cancel_url: orderUrl(workspace.slug, order, "?payment=canceled"),
  });
  if (!session.url) throw new Error(`Stripe returned no URL for checkout session ${session.id}`);
  await tx.update(evaluationOrders).set({ stripeCheckoutSessionId: session.id }).where(eq(evaluationOrders.id, order.id));
  return session.url;
}

/**
 * "redirect" to the payment page; "paid" when the last session was paid and the webhook will
 * confirm it shortly; "closed" when the order no longer waits for a payment (it was cancelled).
 */
export type CheckoutStart = { status: "redirect"; url: string } | { status: "paid" } | { status: "closed" };

/** A session counts as paid only once Stripe has the money: completing it isn't enough. */
function isPaid(session: Stripe.Checkout.Session): boolean {
  return session.status === "complete" && session.payment_status === "paid";
}

/**
 * Where to pay an unpaid Premium order: its Checkout session while that is still open,
 * otherwise a new one. The order row stays locked while the session is looked up or made, so
 * two tabs or clicks never make two payable sessions for one order. A session completed
 * without the money arriving leaves the order payable through a new session.
 */
export async function checkoutForOrder(stripe: Stripe, input: CheckoutInput): Promise<CheckoutStart> {
  return getDb().transaction(async (tx): Promise<CheckoutStart> => {
    const [order] = await tx
      .select()
      .from(evaluationOrders)
      .where(and(eq(evaluationOrders.id, input.order.id), eq(evaluationOrders.workspaceId, input.workspace.id)))
      .for("update");
    if (!order) return { status: "closed" };
    if (order.paidAt) return { status: "paid" };
    if (!awaitingPayment(order)) return { status: "closed" };
    if (order.stripeCheckoutSessionId) {
      const existing = await stripe.checkout.sessions.retrieve(order.stripeCheckoutSessionId);
      if (isPaid(existing)) return { status: "paid" };
      if (existing.status === "open" && existing.url) return { status: "redirect", url: existing.url };
    }
    return { status: "redirect", url: await createCheckout(stripe, tx, { ...input, order }) };
  });
}

/**
 * Closes an unpaid order's Checkout session so it can't be paid after the order is
 * cancelled. False when the payment already went through.
 */
export async function closeCheckout(stripe: Stripe, sessionId: string): Promise<boolean> {
  const session = await stripe.checkout.sessions.retrieve(sessionId);
  if (isPaid(session)) return false;
  if (session.status === "open") await stripe.checkout.sessions.expire(sessionId);
  return true;
}

// ---------- withdrawal ----------

const WITHDRAWN_REASON = {
  full: "Withdrawn before G1 was signed; refunded in full.",
  half: "Withdrawn after G1 was signed; half the price refunded.",
} as const;

export type WithdrawOutcome = { ok: true; terms: WithdrawalTerms } | { ok: false; reason: string };

/**
 * Withdraws a Premium order: cancels it while unpaid (closing its Checkout session first, so
 * it can't be paid afterwards), or stops the review and refunds in full before G1 is signed
 * and half after. `expectedRefundCents` is the refund the member confirmed; if a gate was
 * signed since, nothing changes and they confirm the new amount. The delivery clock stops, the
 * refund job is queued in the same transaction (so Stripe errors retry and the refund can't
 * be lost), an application stops being flagged for the review it requested, and the
 * workspace's owners and the member who ordered are emailed. Callers check who may withdraw.
 */
export async function withdrawPremiumOrder(
  order: OrderRow,
  by: { userId: string; name: string },
  expectedRefundCents: number,
): Promise<WithdrawOutcome> {
  const refused = (reason: string): WithdrawOutcome => ({ ok: false, reason });
  const tooLate = `This ${isInvestorReview(order) ? "review" : "evaluation"} can’t be withdrawn any more.`;
  if (order.tier !== "premium" || !canWithdraw(order.state)) return refused(tooLate);
  const stripe = getStripe();
  if (order.paidAt === null && order.stripeCheckoutSessionId && stripe) {
    if (!(await closeCheckout(stripe, order.stripeCheckoutSessionId))) {
      return refused("Your payment just went through. Refresh the page, then withdraw for a full refund.");
    }
  }
  if (order.paidAt !== null && !stripe) return refused("Refunds can’t be issued right now. Try again later or contact support.");

  const outcome = await getDb().transaction(async (tx): Promise<WithdrawOutcome> => {
    const [current] = await tx
      .select()
      .from(evaluationOrders)
      .where(and(eq(evaluationOrders.id, order.id), eq(evaluationOrders.workspaceId, order.workspaceId)))
      .for("update");
    if (!current || !canWithdraw(current.state)) return refused(tooLate);
    const g1Signed = isG1Signed(await gateRows(current.id, tx));
    const terms = withdrawalTerms(current, g1Signed);
    const refundCents = terms.kind === "refund" ? terms.refundCents : 0;
    if (refundCents !== expectedRefundCents) {
      return refused(`The refund changed while you were deciding: it is now ${moneyExact(refundCents / 100, current.currency)}. Check it and confirm again.`);
    }
    const now = new Date();
    await tx
      .update(evaluationOrders)
      .set({
        state: "withdrawn",
        withdrawnAt: now,
        refundCents,
        refundReason: terms.kind === "refund" ? WITHDRAWN_REASON[terms.share] : null,
        ...resumeClock(current, now),
      })
      .where(eq(evaluationOrders.id, current.id));
    if (current.source === "inbound_application" && current.applicationId) {
      await tx
        .update(applications)
        .set({ reviewRequested: false })
        .where(
          and(
            eq(applications.id, current.applicationId),
            eq(applications.workspaceId, current.workspaceId),
            eq(applications.reviewOrderId, current.id),
          ),
        );
    }
    await recordAudit(
      {
        workspaceId: current.workspaceId,
        actorType: "user",
        actorId: by.userId,
        action: "evaluation_order.withdraw",
        targetType: "evaluation_order",
        targetId: current.id,
        meta: { paid: current.paidAt !== null, g1Signed, refundCents, fromState: current.state, source: current.source },
      },
      tx,
    );
    if (terms.kind === "refund") await enqueueOrderRefund(current.id, tx);
    return { ok: true, terms };
  });
  if (!outcome.ok) return outcome;

  const { terms } = outcome;
  const what = isInvestorReview(order) ? `Premium review of ${order.companyName}` : `Premium evaluation of ${order.companyName}`;
  await emailOrderTeam(order, {
    subject: terms.kind === "refund" ? `${what} withdrawn` : `Premium order for ${order.companyName} cancelled`,
    lines:
      terms.kind === "refund"
        ? [
            `${by.name} withdrew the ${what}. The review has stopped.`,
            `We’re refunding ${moneyExact(terms.refundCents / 100, order.currency)}${terms.share === "half" ? ", half the price, as G1 was already signed" : ", the full price"}, plus any VAT on it, to the card that paid. It arrives in 5 to 10 business days.`,
          ]
        : [`${by.name} cancelled the Premium order for ${order.companyName} before it was paid. Nothing was charged.`],
    dedupeKey: `premium.withdrawn:${order.id}`,
  });
  return outcome;
}

// ---------- the webhook's effect ----------

export type PaymentOutcome =
  | "order_paid"
  | "order_unchanged"
  | "order_missing"
  | "amount_mismatch"
  | "paid_after_cancel"
  | "duplicate_payment";

type Applied = { outcome: PaymentOutcome; order: OrderRow | null };

/** The Stripe event a payment arrived with; `paidAt` is when the customer paid (the event's creation). */
export type PaymentSource = { eventId: string; eventType: string; paidAt: Date };

/**
 * Records a Premium payment: paid, material complete and the delivery promise counted from
 * the moment the customer paid, in one transaction with its audit (and, for a review an
 * investor requested, the application marked as under review by this order); then queues the
 * AI draft. Safe to call again for the same payment (Stripe redelivers): it changes nothing
 * and re-queues the draft only if the order still waits for it. A payment for an order
 * cancelled in the meantime is refunded in full; a second payment for an order already paid
 * is refunded too.
 */
export async function applyPremiumPayment(payment: PremiumPayment, source: PaymentSource): Promise<PaymentOutcome> {
  const { outcome, order } = await getDb().transaction(async (tx): Promise<Applied> => {
    const [current] = await tx
      .select()
      .from(evaluationOrders)
      .where(
        and(
          eq(evaluationOrders.id, payment.orderId),
          eq(evaluationOrders.workspaceId, payment.workspaceId),
          eq(evaluationOrders.tier, "premium"),
        ),
      )
      .for("update");
    if (!current) return { outcome: "order_missing", order: null };
    if (payment.currency !== current.currency.toLowerCase() || payment.amountSubtotal !== current.priceCents) {
      return { outcome: "amount_mismatch", order: current };
    }
    if (current.paidAt) {
      return { outcome: current.stripePaymentIntentId === payment.paymentIntentId ? "order_unchanged" : "duplicate_payment", order: current };
    }
    if (current.state !== "ordered" && current.state !== "withdrawn") {
      throw new Error(`Premium order ${current.id} is ${current.state} but was never paid`);
    }

    const { paidAt } = source;
    const paid = { paidAt, stripeCheckoutSessionId: payment.checkoutSessionId, stripePaymentIntentId: payment.paymentIntentId };
    const cancelled = current.state === "withdrawn";
    const [updated] = await tx
      .update(evaluationOrders)
      .set(
        cancelled
          ? { ...paid, refundCents: current.priceCents, refundReason: PAID_AFTER_CANCEL_REASON }
          : { ...paid, materialCompleteAt: paidAt, promisedAt: promisedAtFor(current.stage, paidAt) },
      )
      .where(eq(evaluationOrders.id, current.id))
      .returning();
    if (!cancelled && current.source === "inbound_application" && current.applicationId) {
      await tx
        .update(applications)
        .set({ reviewRequested: true, reviewOrderId: current.id })
        .where(and(eq(applications.id, current.applicationId), eq(applications.workspaceId, current.workspaceId)));
    }
    await recordAudit(
      {
        workspaceId: current.workspaceId,
        actorType: "system",
        action: cancelled ? "evaluation_order.paid_after_cancel" : "evaluation_order.paid",
        targetType: "evaluation_order",
        targetId: current.id,
        meta: {
          checkoutSessionId: payment.checkoutSessionId,
          paymentIntentId: payment.paymentIntentId,
          amountCents: payment.amountSubtotal,
          currency: payment.currency,
          eventId: source.eventId,
          eventType: source.eventType,
        },
      },
      tx,
    );
    return { outcome: cancelled ? "paid_after_cancel" : "order_paid", order: updated! };
  });

  if (!order) return outcome;
  if ((outcome === "order_paid" || outcome === "order_unchanged") && order.state === "ordered" && order.materialCompleteAt) {
    await enqueueEvaluationDraft(order.id);
  }
  if (order.state === "withdrawn" && order.refundCents > 0 && (outcome === "paid_after_cancel" || outcome === "order_unchanged")) {
    await enqueueOrderRefund(order.id);
  }
  if (outcome === "duplicate_payment") {
    await recordAudit({
      workspaceId: order.workspaceId,
      actorType: "system",
      action: "evaluation_order.duplicate_payment",
      targetType: "evaluation_order",
      targetId: order.id,
      meta: { paymentIntentId: payment.paymentIntentId, checkoutSessionId: payment.checkoutSessionId, eventId: source.eventId },
    });
    await enqueueJob(
      PREMIUM_DUPLICATE_REFUND_JOB,
      { orderId: order.id, paymentIntentId: payment.paymentIntentId },
      { dedupeKey: `${PREMIUM_DUPLICATE_REFUND_JOB}:${payment.paymentIntentId}` },
    );
  }
  return outcome;
}

/**
 * A delayed payment method failed after Checkout completed. Nothing was marked paid, so the
 * order stays payable (its page opens a new Checkout session) and cancellable; the failure is
 * audited. "order_missing" when the session names no Premium order of that workspace.
 */
export async function recordPremiumPaymentFailure(
  payment: CapturedPayment,
  source: Pick<PaymentSource, "eventId" | "eventType">,
): Promise<"payment_failed" | "order_missing"> {
  if (!payment.orderId || !payment.workspaceId) return "order_missing";
  const [order] = await getDb()
    .select({ id: evaluationOrders.id, workspaceId: evaluationOrders.workspaceId })
    .from(evaluationOrders)
    .where(
      and(
        eq(evaluationOrders.id, payment.orderId),
        eq(evaluationOrders.workspaceId, payment.workspaceId),
        eq(evaluationOrders.tier, "premium"),
      ),
    )
    .limit(1);
  if (!order) return "order_missing";
  await recordAudit({
    workspaceId: order.workspaceId,
    actorType: "system",
    action: "evaluation_order.payment_failed",
    targetType: "evaluation_order",
    targetId: order.id,
    meta: {
      checkoutSessionId: payment.checkoutSessionId,
      paymentIntentId: payment.paymentIntentId,
      eventId: source.eventId,
      eventType: source.eventType,
    },
  });
  return "payment_failed";
}

// ---------- payments that can't be applied ----------

export type UnappliedReason = "order_missing" | "amount_mismatch" | "invalid_payment";

/**
 * Money Stripe captured for a Premium checkout that can't be applied to its order: the order
 * is gone, the amount or currency differs from its price, or the session doesn't parse. The
 * order (if any) stays as it was; the payment is audited and refunded in full by a job, once
 * per payment intent (Stripe redelivers, the dedupe key and the refund lookup absorb it).
 */
export async function refundUnappliedPayment(
  payment: CapturedPayment,
  reason: UnappliedReason,
  source: Pick<PaymentSource, "eventId" | "eventType">,
): Promise<void> {
  // Only an order that exists ties the payment to a workspace; otherwise its metadata is kept as evidence.
  const workspaceId = reason === "amount_mismatch" ? payment.workspaceId : null;
  const refundIntentId = (payment.amountTotal ?? 0) > 0 ? payment.paymentIntentId : null;
  await recordAudit({
    workspaceId,
    actorType: "system",
    action: "evaluation_order.payment_unapplied",
    targetType: payment.orderId ? "evaluation_order" : undefined,
    targetId: payment.orderId ?? undefined,
    meta: {
      reason,
      checkoutSessionId: payment.checkoutSessionId,
      paymentIntentId: payment.paymentIntentId,
      amountSubtotal: payment.amountSubtotal,
      amountTotal: payment.amountTotal,
      currency: payment.currency,
      claimedWorkspaceId: payment.workspaceId,
      refundQueued: refundIntentId !== null,
      eventId: source.eventId,
      eventType: source.eventType,
    },
  });
  if (!refundIntentId) return;
  await enqueueJob(
    PREMIUM_UNAPPLIED_REFUND_JOB,
    { paymentIntentId: refundIntentId, orderId: payment.orderId, workspaceId },
    { dedupeKey: `${PREMIUM_UNAPPLIED_REFUND_JOB}:${refundIntentId}` },
  );
}

// ---------- refunds ----------

/**
 * Queues the refund an order records (withdrawal, or a payment after cancelling). Pass the
 * transaction that records it, so the refund can't be lost between the two.
 */
export async function enqueueOrderRefund(orderId: string, tx?: Tx): Promise<void> {
  await enqueueJob(PREMIUM_REFUND_JOB, { orderId }, { dedupeKey: `${PREMIUM_REFUND_JOB}:${orderId}`, tx });
}

export type RefundKind = "withdrawal" | "late_delivery" | "duplicate_payment" | "unapplied_payment";

const REFUND_REASON: Record<RefundKind, Stripe.RefundCreateParams.Reason | undefined> = {
  withdrawal: "requested_by_customer",
  late_delivery: undefined,
  duplicate_payment: "duplicate",
  unapplied_payment: undefined,
};

/**
 * Refunds a share (0 to 1) of what was actually charged on a payment intent, VAT included,
 * at most once per order (or, without one, per payment intent) and kind: a refund already
 * made is found by its metadata (then `created` is false), and the idempotency key covers a
 * retry that crashed between Stripe and the database.
 */
export async function refundPayment(
  stripe: Stripe,
  input: { orderId: string | null; paymentIntentId: string; kind: RefundKind; share: number },
): Promise<{ refund: Stripe.Refund; created: boolean }> {
  const about = input.orderId ? `order ${input.orderId}` : `payment ${input.paymentIntentId}`;
  if (!(input.share > 0 && input.share <= 1)) throw new Error(`Refund share ${input.share} for ${about} is out of range`);
  const existing = await stripe.refunds.list({ payment_intent: input.paymentIntentId, limit: 100 });
  const made = existing.data.find(
    (r) =>
      (r.metadata?.orderId ?? null) === input.orderId &&
      r.metadata?.kind === input.kind &&
      r.status !== "failed" &&
      r.status !== "canceled",
  );
  if (made) return { refund: made, created: false };

  const intent = await stripe.paymentIntents.retrieve(input.paymentIntentId);
  const amount = Math.round(intent.amount_received * input.share);
  if (amount <= 0) throw new Error(`Payment ${input.paymentIntentId} has nothing to refund for ${about}`);
  const refund = await stripe.refunds.create(
    {
      payment_intent: input.paymentIntentId,
      amount,
      reason: REFUND_REASON[input.kind],
      metadata: input.orderId ? { orderId: input.orderId, kind: input.kind } : { kind: input.kind },
    },
    { idempotencyKey: `refund:${input.kind}:${input.orderId ?? "none"}:${input.paymentIntentId}` },
  );
  return { refund, created: true };
}
