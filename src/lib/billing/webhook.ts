import "server-only";
import Stripe from "stripe";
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

export type WebhookOutcome = SyncResult | "ignored" | "subscription_missing";

/**
 * Handles one verified Stripe event. The subscription is re-read from Stripe rather than
 * taken from the event body, so late, out-of-order and replayed deliveries all converge on
 * Stripe's current state.
 */
export async function handleStripeEvent(stripe: Stripe, event: Stripe.Event): Promise<WebhookOutcome> {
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
