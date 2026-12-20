import "server-only";
import Stripe from "stripe";
import { capturedPayment, isPremiumCheckout, parsePremiumPayment } from "@/lib/evaluate/premium-checkout";
import {
  applyPremiumPayment,
  recordPremiumPaymentFailure,
  refundUnappliedPayment,
  type PaymentOutcome,
} from "@/lib/evaluate/premium-payment";
import { applyStripeSubscription, type SyncResult } from "./subscriptions";

type SubscriptionRef = { subscriptionId: string; workspaceId: string | null };

const idOf = (value: string | { id: string }) => (typeof value === "string" ? value : value.id);

/** The subscription an event is about, for the event types billing listens to. */
function subscriptionRef(event: Stripe.Event): SubscriptionRef | null {
  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object;
      if (session.mode !== "subscription" || !session.subscription) return null;
      return { subscriptionId: idOf(session.subscription), workspaceId: session.client_reference_id };
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      return { subscriptionId: event.data.object.id, workspaceId: null };
    case "invoice.payment_failed": {
      const subscription = event.data.object.parent?.subscription_details?.subscription;
      return subscription ? { subscriptionId: idOf(subscription), workspaceId: null } : null;
    }
    default:
      return null;
  }
}

export type WebhookOutcome =
  | SyncResult
  | PaymentOutcome
  | "ignored"
  | "subscription_missing"
  | "payment_pending"
  | "payment_failed"
  | "invalid_payment";

type PaymentCheckoutEvent = Stripe.CheckoutSessionCompletedEvent | Stripe.CheckoutSessionAsyncPaymentSucceededEvent;

/**
 * A one-off Checkout payment: completed, or settled later for a delayed payment method.
 * Only Premium orders are sold this way: founders' evaluations, and the reviews investors
 * request on inbound applications (paying for one marks its application under review). The
 * session is re-read from Stripe,
 * like subscriptions, so a replay sees its current state; an unpaid session waits. Money
 * captured that can't be applied to its order is audited and refunded, never just logged.
 */
async function handlePaymentCheckout(stripe: Stripe, event: PaymentCheckoutEvent): Promise<WebhookOutcome> {
  if (!isPremiumCheckout(event.data.object)) return "ignored";
  const session = await stripe.checkout.sessions.retrieve(event.data.object.id);
  if (session.payment_status !== "paid") return "payment_pending";
  const source = { eventId: event.id, eventType: event.type };
  const payment = parsePremiumPayment(session);
  const outcome = payment ? await applyPremiumPayment(payment, { ...source, paidAt: new Date(event.created * 1000) }) : "invalid_payment";
  if (outcome === "order_missing" || outcome === "amount_mismatch" || outcome === "invalid_payment") {
    await refundUnappliedPayment(capturedPayment(session), outcome, source);
  }
  return outcome;
}

/**
 * Handles one verified Stripe event. The subscription is re-read from Stripe rather than
 * taken from the event body, so late, out-of-order and replayed deliveries all converge on
 * Stripe's current state.
 */
export async function handleStripeEvent(stripe: Stripe, event: Stripe.Event): Promise<WebhookOutcome> {
  if (
    (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") &&
    event.data.object.mode === "payment"
  ) {
    return handlePaymentCheckout(stripe, event);
  }
  if (event.type === "checkout.session.async_payment_failed" && event.data.object.mode === "payment") {
    // The order stays unpaid, so the customer can pay again from its page.
    if (!isPremiumCheckout(event.data.object)) return "ignored";
    return recordPremiumPaymentFailure(capturedPayment(event.data.object), { eventId: event.id, eventType: event.type });
  }
  const ref = subscriptionRef(event);
  if (!ref) return "ignored";

  let subscription: Stripe.Subscription;
  try {
    subscription = await stripe.subscriptions.retrieve(ref.subscriptionId);
  } catch (error) {
    if (error instanceof Stripe.errors.StripeInvalidRequestError && error.code === "resource_missing") {
      return "subscription_missing";
    }
    throw error;
  }
  return applyStripeSubscription(subscription, {
    workspaceId: ref.workspaceId,
    eventId: event.id,
    eventType: event.type,
  });
}
