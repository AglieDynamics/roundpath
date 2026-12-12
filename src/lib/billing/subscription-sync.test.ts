import { describe, expect, it } from "vitest";
import type { PriceIds } from "./catalog";
import {
  planSubscriptionSync,
  snapshotFromStripe,
  subscriptionPhase,
  type StripeSnapshot,
  type StripeSubscriptionInput,
  type SubscriptionRowState,
} from "./subscription-sync";

const ids: PriceIds = {
  plans: {
    founder_pro: { month: "price_fp_m", year: "price_fp_y" },
    investor_pro: { month: "price_ip_m", year: "price_ip_y" },
    investor_fund: { month: "price_if_m", year: "price_if_y" },
  },
  seat: { month: "price_seat_m", year: "price_seat_y" },
};

const NOW = new Date("2026-12-11T12:00:00Z");
const PERIOD_END = 1_798_000_000; // unix seconds
const DAY = 86_400_000;

function stripeSub(overrides: Partial<StripeSubscriptionInput> = {}): StripeSubscriptionInput {
  return {
    id: "sub_1",
    status: "active",
    customer: "cus_1",
    cancel_at_period_end: false,
    cancel_at: null,
    ended_at: null,
    items: { data: [{ price: { id: "price_if_m" }, quantity: 1, current_period_end: PERIOD_END }] },
    ...overrides,
  };
}

const freeRow: SubscriptionRowState = {
  plan: "free",
  status: "none",
  interval: null,
  seats: 1,
  trialPlan: null,
  trialEndsAt: null,
  currentPeriodEnd: null,
  cancelAtPeriodEnd: false,
  readOnlyPlan: null,
  readOnlyUntil: null,
  stripeCustomerId: "cus_1",
  stripeSubscriptionId: null,
};

function snapshot(overrides: Partial<StripeSnapshot> = {}): StripeSnapshot {
  return {
    subscriptionId: "sub_1",
    customerId: "cus_1",
    phase: "active",
    plan: "investor_pro",
    interval: "month",
    seats: 1,
    currentPeriodEnd: new Date(PERIOD_END * 1000),
    cancelAtPeriodEnd: false,
    endedAt: null,
    ...overrides,
  };
}

/** The row after applying a sync plan. */
function apply(row: SubscriptionRowState, snap: StripeSnapshot): SubscriptionRowState {
  return { ...row, ...planSubscriptionSync(row, snap, NOW).changes };
}

describe("subscriptionPhase", () => {
  it("maps Stripe statuses to access", () => {
    expect(subscriptionPhase("active")).toBe("active");
    expect(subscriptionPhase("trialing")).toBe("active");
    expect(subscriptionPhase("past_due")).toBe("past_due");
    expect(subscriptionPhase("canceled")).toBe("ended");
    expect(subscriptionPhase("unpaid")).toBe("ended");
    expect(subscriptionPhase("paused")).toBe("ended");
    expect(subscriptionPhase("incomplete")).toBe("pending");
    expect(subscriptionPhase("incomplete_expired")).toBe("pending");
    expect(subscriptionPhase("some_future_status")).toBe("pending");
  });
});

describe("snapshotFromStripe", () => {
  it("reads plan, interval, customer and period end from the plan price", () => {
    const snap = snapshotFromStripe(stripeSub({ customer: { id: "cus_9" } }), ids);
    expect(snap).toMatchObject({
      subscriptionId: "sub_1",
      customerId: "cus_9",
      phase: "active",
      plan: "investor_fund",
      interval: "month",
      seats: 5,
      cancelAtPeriodEnd: false,
      endedAt: null,
    });
    expect(snap?.currentPeriodEnd.getTime()).toBe(PERIOD_END * 1000);
  });

  it("adds the seat quantity to the included seats", () => {
    const snap = snapshotFromStripe(
      stripeSub({
        items: {
          data: [
            { price: { id: "price_if_y" }, quantity: 1, current_period_end: PERIOD_END },
            { price: { id: "price_seat_y" }, quantity: 3, current_period_end: PERIOD_END },
          ],
        },
      }),
      ids,
    );
    expect(snap).toMatchObject({ plan: "investor_fund", interval: "year", seats: 8 });
  });

  it("treats a scheduled cancellation as cancelling at that date", () => {
    const cancelAt = PERIOD_END - 86_400;
    const snap = snapshotFromStripe(stripeSub({ cancel_at: cancelAt }), ids);
    expect(snap?.cancelAtPeriodEnd).toBe(true);
    expect(snap?.currentPeriodEnd.getTime()).toBe(cancelAt * 1000);
  });

  it("returns null when no price belongs to one of our plans", () => {
    const sub = stripeSub({ items: { data: [{ price: { id: "price_x" }, quantity: 1, current_period_end: PERIOD_END }] } });
    expect(snapshotFromStripe(sub, ids)).toBeNull();
  });
});

describe("planSubscriptionSync", () => {
  it("starts a paid plan and clears trial and read-only fields", () => {
    const trialRow: SubscriptionRowState = {
      ...freeRow,
      status: "trialing",
      trialPlan: "investor_pro",
      trialEndsAt: new Date(NOW.getTime() + 5 * DAY),
      readOnlyPlan: "investor_pro",
      readOnlyUntil: new Date(NOW.getTime() + 60 * DAY),
    };
    const result = planSubscriptionSync(trialRow, snapshot(), NOW);
    expect(result.action).toBe("billing.subscription_start");
    expect(result.changes).toMatchObject({
      plan: "investor_pro",
      status: "active",
      interval: "month",
      stripeSubscriptionId: "sub_1",
      trialPlan: null,
      trialEndsAt: null,
      readOnlyPlan: null,
      readOnlyUntil: null,
    });
  });

  it("is a no-op when the same snapshot is applied again", () => {
    const once = apply(freeRow, snapshot());
    expect(planSubscriptionSync(once, snapshot(), NOW)).toEqual({ changes: {}, action: null });
  });

  it("records payment failures and recoveries", () => {
    const active = apply(freeRow, snapshot());
    const failed = planSubscriptionSync(active, snapshot({ phase: "past_due" }), NOW);
    expect(failed).toEqual({ changes: { status: "past_due" }, action: "billing.payment_failed" });
    const pastDue = { ...active, ...failed.changes };
    expect(planSubscriptionSync(pastDue, snapshot(), NOW).action).toBe("billing.payment_recovered");
  });

  it("records plan, seat and cancellation changes as updates", () => {
    const active = apply(freeRow, snapshot());
    const result = planSubscriptionSync(active, snapshot({ cancelAtPeriodEnd: true }), NOW);
    expect(result).toEqual({ changes: { cancelAtPeriodEnd: true }, action: "billing.subscription_update" });
  });

  it("makes the workspace read-only for 90 days from the end of the subscription", () => {
    const active = apply(freeRow, snapshot({ cancelAtPeriodEnd: true }));
    const endedAt = new Date("2026-12-01T00:00:00Z");
    const result = planSubscriptionSync(active, snapshot({ phase: "ended", endedAt }), NOW);
    expect(result.action).toBe("billing.subscription_end");
    expect(result.changes).toMatchObject({
      plan: "free",
      status: "canceled",
      cancelAtPeriodEnd: false,
      readOnlyPlan: "investor_pro",
    });
    expect(result.changes.readOnlyUntil?.getTime()).toBe(endedAt.getTime() + 90 * DAY);
  });

  it("uses the current time when Stripe has no end date (unpaid)", () => {
    const active = apply(freeRow, snapshot());
    const result = planSubscriptionSync(active, snapshot({ phase: "ended" }), NOW);
    expect(result.changes.readOnlyUntil?.getTime()).toBe(NOW.getTime() + 90 * DAY);
  });

  it("ignores a replayed cancellation", () => {
    const active = apply(freeRow, snapshot());
    const ended = apply(active, snapshot({ phase: "ended" }));
    expect(planSubscriptionSync(ended, snapshot({ phase: "ended" }), NOW)).toEqual({ changes: {}, action: null });
  });

  it("ignores the end of a subscription that no longer grants access", () => {
    const active = apply(freeRow, snapshot({ subscriptionId: "sub_2" }));
    expect(planSubscriptionSync(active, snapshot({ phase: "ended" }), NOW).action).toBeNull();
    const trialing: SubscriptionRowState = { ...freeRow, status: "trialing", stripeSubscriptionId: "sub_1" };
    expect(planSubscriptionSync(trialing, snapshot({ phase: "ended" }), NOW).action).toBeNull();
  });

  it("restarts access when an ended subscription is paid again", () => {
    const active = apply(freeRow, snapshot());
    const ended = apply(active, snapshot({ phase: "ended" }));
    const result = planSubscriptionSync(ended, snapshot(), NOW);
    expect(result.action).toBe("billing.subscription_start");
    expect(result.changes).toMatchObject({ plan: "investor_pro", status: "active", readOnlyPlan: null, readOnlyUntil: null });
  });

  it("leaves access alone while the first payment is pending", () => {
    const trialing: SubscriptionRowState = { ...freeRow, status: "trialing", trialPlan: "investor_pro" };
    expect(planSubscriptionSync(trialing, snapshot({ phase: "pending" }), NOW)).toEqual({ changes: {}, action: null });
    const noCustomer = { ...freeRow, stripeCustomerId: null };
    expect(planSubscriptionSync(noCustomer, snapshot({ phase: "pending" }), NOW)).toEqual({
      changes: { stripeCustomerId: "cus_1" },
      action: null,
    });
  });
});
