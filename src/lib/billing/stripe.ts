import "server-only";
import Stripe from "stripe";
import { env } from "@/lib/env";
import {
  planPriceId,
  seatPriceId,
  sellsExtraSeats,
  type BillingInterval,
  type PaidPlanId,
  type PriceIds,
} from "./catalog";

let client: Stripe | undefined;

/** Whether a Stripe secret key is configured. Plans also need their price ids to be sold. */
export function stripeConnected(): boolean {
  return Boolean(env.STRIPE_SECRET_KEY);
}

/**
 * Whether one-off card payments (Premium evaluations) can be taken: Checkout needs the
 * secret key, and only the signed webhook confirms a payment, so it needs its secret too.
 */
export function paymentsReady(): boolean {
  return Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET);
}

/** Whether Stripe Tax is active on the account, so Checkout can add VAT to a one-off payment. */
export async function stripeTaxActive(stripe: Stripe): Promise<boolean> {
  const settings = await stripe.tax.settings.retrieve();
  return settings.status === "active";
}

/** The Stripe client, or null while STRIPE_SECRET_KEY isn't set (billing not connected). */
export function getStripe(): Stripe | null {
  const key = env.STRIPE_SECRET_KEY;
  if (!key) return null;
  client ??= new Stripe(key, { maxNetworkRetries: 2, timeout: 20_000 });
  return client;
}

/** Stripe price ids from the environment; unset ones are undefined. */
export function stripePriceIds(): PriceIds {
  return {
    plans: {
      founder_pro: { month: env.STRIPE_PRICE_FOUNDER_PRO_MONTH, year: env.STRIPE_PRICE_FOUNDER_PRO_YEAR },
      investor_pro: { month: env.STRIPE_PRICE_INVESTOR_PRO_MONTH, year: env.STRIPE_PRICE_INVESTOR_PRO_YEAR },
      investor_fund: { month: env.STRIPE_PRICE_INVESTOR_FUND_MONTH, year: env.STRIPE_PRICE_INVESTOR_FUND_YEAR },
    },
    seat: { month: env.STRIPE_PRICE_INVESTOR_FUND_SEAT_MONTH, year: env.STRIPE_PRICE_INVESTOR_FUND_SEAT_YEAR },
  };
}

export type CheckoutPrices = { planPriceId: string; seatPriceId: string | null };

/**
 * The prices to sell a plan for an interval, or null when it can't be bought yet: Stripe
 * isn't connected or a price id is missing. Investor Fund also needs its extra-seat price,
 * so the team can grow after checkout.
 */
export function checkoutPrices(plan: PaidPlanId, interval: BillingInterval): CheckoutPrices | null {
  if (!stripeConnected()) return null;
  const ids = stripePriceIds();
  const planId = planPriceId(ids, plan, interval);
  if (!planId) return null;
  if (!sellsExtraSeats(plan)) return { planPriceId: planId, seatPriceId: null };
  const seatId = seatPriceId(ids, interval);
  return seatId ? { planPriceId: planId, seatPriceId: seatId } : null;
}

export type CheckoutAvailability = Record<PaidPlanId, Record<BillingInterval, boolean>>;

/** Which plan and interval combinations can be bought right now. */
export function checkoutAvailability(): CheckoutAvailability {
  const forPlan = (plan: PaidPlanId) => ({
    month: checkoutPrices(plan, "month") != null,
    year: checkoutPrices(plan, "year") != null,
  });
  return {
    founder_pro: forPlan("founder_pro"),
    investor_pro: forPlan("investor_pro"),
    investor_fund: forPlan("investor_fund"),
  };
}
