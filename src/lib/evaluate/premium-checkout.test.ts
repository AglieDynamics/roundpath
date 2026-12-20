import type Stripe from "stripe";
import { describe, expect, it } from "vitest";
import { capturedPayment, isPremiumCheckout, parsePremiumPayment, PREMIUM_PAYMENT_KIND } from "./premium-checkout";

const ORDER = "6f0c1a52-6b7e-4f39-9b8f-2a4c1d1e0b11";
const WORKSPACE = "0d6c2f9e-3a1b-4c55-8e2d-7f9a1b3c5d70";

/** The fields of a Checkout session the webhook reads; the rest of Stripe's object is irrelevant here. */
function session(overrides: Record<string, unknown> = {}): Stripe.Checkout.Session {
  return {
    id: "cs_test_a1",
    object: "checkout.session",
    mode: "payment",
    payment_status: "paid",
    payment_intent: "pi_test_1",
    amount_subtotal: 150_000,
    amount_total: 181_500,
    currency: "eur",
    metadata: { kind: PREMIUM_PAYMENT_KIND, orderId: ORDER, workspaceId: WORKSPACE },
    ...overrides,
  } as unknown as Stripe.Checkout.Session;
}

describe("parsePremiumPayment", () => {
  it("reads a paid Premium session: ids, the pre-tax amount and the order", () => {
    expect(parsePremiumPayment(session())).toEqual({
      checkoutSessionId: "cs_test_a1",
      paymentIntentId: "pi_test_1",
      amountSubtotal: 150_000,
      currency: "eur",
      orderId: ORDER,
      workspaceId: WORKSPACE,
    });
  });

  it("accepts an expanded payment intent", () => {
    expect(parsePremiumPayment(session({ payment_intent: { id: "pi_test_2", object: "payment_intent" } }))?.paymentIntentId).toBe("pi_test_2");
  });

  it("refuses sessions that aren't a settled Premium payment", () => {
    for (const bad of [
      { payment_status: "unpaid" },
      { mode: "subscription" },
      { payment_intent: null },
      { metadata: { kind: "other", orderId: ORDER, workspaceId: WORKSPACE } },
      { metadata: { kind: PREMIUM_PAYMENT_KIND, orderId: "not-a-uuid", workspaceId: WORKSPACE } },
      { metadata: { kind: PREMIUM_PAYMENT_KIND, orderId: ORDER } },
      { amount_subtotal: 1500.5 },
    ]) {
      expect(parsePremiumPayment(session(bad))).toBeNull();
    }
  });
});

describe("isPremiumCheckout", () => {
  it("goes by the metadata kind", () => {
    expect(isPremiumCheckout(session())).toBe(true);
    expect(isPremiumCheckout(session({ metadata: {} }))).toBe(false);
    expect(isPremiumCheckout(session({ metadata: null }))).toBe(false);
  });
});

describe("capturedPayment", () => {
  it("reads what a paid session captured, for refunding it", () => {
    expect(capturedPayment(session())).toEqual({
      checkoutSessionId: "cs_test_a1",
      paymentIntentId: "pi_test_1",
      amountSubtotal: 150_000,
      amountTotal: 181_500,
      currency: "eur",
      orderId: ORDER,
      workspaceId: WORKSPACE,
    });
  });

  it("keeps the money's trail from a session that doesn't parse as a Premium payment", () => {
    const captured = capturedPayment(
      session({ payment_intent: { id: "pi_test_3", object: "payment_intent" }, metadata: { kind: PREMIUM_PAYMENT_KIND, orderId: "not-a-uuid" } }),
    );
    expect(captured).toMatchObject({ paymentIntentId: "pi_test_3", amountTotal: 181_500, orderId: null, workspaceId: null });
  });

  it("has no payment intent to refund when the session names none", () => {
    expect(capturedPayment(session({ payment_intent: null })).paymentIntentId).toBeNull();
  });
});
