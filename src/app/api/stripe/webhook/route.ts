import { NextResponse } from "next/server";
import Stripe from "stripe";
import { getStripe } from "@/lib/billing/stripe";
import { handleStripeEvent, type WebhookOutcome } from "@/lib/billing/webhook";
import { env } from "@/lib/env";

/**
 * Outcomes where a real event couldn't be matched to our data, or needs a person to look at
 * it. Premium money among them is already audited and queued for a full refund; the log only
 * flags it.
 */
const NOT_APPLIED: ReadonlySet<WebhookOutcome> = new Set([
  "unknown_price",
  "unknown_workspace",
  "subscription_missing",
  "order_missing",
  "amount_mismatch",
  "invalid_payment",
]);

/**
 * Stripe webhook endpoint. Verifies the signature against the raw body, then syncs the
 * subscription the event is about, or records a Premium payment (a founder's evaluation or an
 * investor's review of an application). Answers 400
 * for a bad signature and 500 when processing fails, so Stripe retries; anything else is
 * acknowledged with 200.
 */
export async function POST(request: Request) {
  const stripe = getStripe();
  const secret = env.STRIPE_WEBHOOK_SECRET;
  if (!stripe || !secret) {
    return NextResponse.json({ error: "Billing is not configured." }, { status: 503 });
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "Missing Stripe signature." }, { status: 400 });

  // The signature covers the exact bytes Stripe sent, so read the body as text, unparsed.
  const body = await request.text();
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(body, signature, secret);
  } catch (error) {
    const message =
      error instanceof Stripe.errors.StripeSignatureVerificationError ? "Invalid Stripe signature." : "Invalid webhook payload.";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  try {
    const outcome = await handleStripeEvent(stripe, event);
    if (NOT_APPLIED.has(outcome)) {
      console.error(`Stripe event ${event.id} (${event.type}) was not applied: ${outcome}`);
    }
    return NextResponse.json({ received: true, outcome });
  } catch (error) {
    console.error(`Stripe event ${event.id} (${event.type}) failed`, error);
    return NextResponse.json({ error: "Webhook processing failed." }, { status: 500 });
  }
}
