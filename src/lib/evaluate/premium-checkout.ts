/**
 * Reading a Stripe Checkout session that pays for a Premium evaluation order. Pure, so the
 * webhook's parsing is tested without the network; the session is checked with Zod rather
 * than trusted for its shape.
 */
import type Stripe from "stripe";
import { z } from "zod";

/** Checkout and payment intent metadata `kind` for Premium orders. */
export const PREMIUM_PAYMENT_KIND = "premium_evaluation";

const intentId = z
  .union([z.string(), z.object({ id: z.string() })])
  .transform((v) => (typeof v === "string" ? v : v.id))
  .pipe(z.string().startsWith("pi_"));

const paidSessionSchema = z.object({
  id: z.string().startsWith("cs_"),
  mode: z.literal("payment"),
  payment_status: z.literal("paid"),
  payment_intent: intentId,
  amount_subtotal: z.number().int().nonnegative(),
  currency: z.string().length(3),
  metadata: z.object({ kind: z.literal(PREMIUM_PAYMENT_KIND), orderId: z.uuid(), workspaceId: z.uuid() }),
});

/** A completed Checkout payment for a Premium order, as the webhook reads it. */
export type PremiumPayment = {
  checkoutSessionId: string;
  paymentIntentId: string;
  /** Before tax, in cents: must equal the order's price. */
  amountSubtotal: number;
  /** Lower case, as Stripe reports it. */
  currency: string;
  orderId: string;
  workspaceId: string;
};

/**
 * What a paid Checkout session captured, read leniently, for refunding money that can't be
 * applied to an order. The ids come from the session's metadata when they are ids at all;
 * the order and workspace they name may not exist.
 */
export type CapturedPayment = {
  checkoutSessionId: string;
  paymentIntentId: string | null;
  amountSubtotal: number | null;
  /** With tax, in cents: what the customer was charged. */
  amountTotal: number | null;
  currency: string | null;
  orderId: string | null;
  workspaceId: string | null;
};

const optionalId = z.uuid().nullable().catch(null);

export function capturedPayment(session: Stripe.Checkout.Session): CapturedPayment {
  const intent = intentId.safeParse(session.payment_intent);
  return {
    checkoutSessionId: session.id,
    paymentIntentId: intent.success ? intent.data : null,
    amountSubtotal: session.amount_subtotal,
    amountTotal: session.amount_total,
    currency: session.currency,
    orderId: optionalId.parse(session.metadata?.orderId ?? null),
    workspaceId: optionalId.parse(session.metadata?.workspaceId ?? null),
  };
}

export function isPremiumCheckout(session: Pick<Stripe.Checkout.Session, "metadata">): boolean {
  return session.metadata?.kind === PREMIUM_PAYMENT_KIND;
}

/** The Premium payment a Checkout session settles, or null while it isn't paid or doesn't parse. */
export function parsePremiumPayment(session: Stripe.Checkout.Session): PremiumPayment | null {
  const parsed = paidSessionSchema.safeParse(session);
  if (!parsed.success) return null;
  const s = parsed.data;
  return {
    checkoutSessionId: s.id,
    paymentIntentId: s.payment_intent,
    amountSubtotal: s.amount_subtotal,
    currency: s.currency,
    orderId: s.metadata.orderId,
    workspaceId: s.metadata.workspaceId,
  };
}
