/**
 * How a Stripe subscription maps onto our subscription row. Pure and clock-injected so the
 * webhook's rules are unit-tested. The webhook always re-reads the subscription from Stripe
 * before applying it, so applying the same snapshot twice changes nothing (replay-safe).
 */
import type { BillingStatus } from "@/lib/entitlements";
import { READ_ONLY_DAYS_AFTER_DOWNGRADE, type PlanId } from "@/lib/plans";
import { resolvePriceId, seatsForPlan, type BillingInterval, type PaidPlanId, type PriceIds } from "./catalog";

/**
 * - active / past_due: the paid plan applies (past_due keeps access while Stripe retries).
 * - ended: the subscription no longer grants access; the workspace becomes read-only.
 * - pending: the first payment hasn't gone through (or never will); nothing changes.
 */
export type SubscriptionPhase = "active" | "past_due" | "ended" | "pending";

export function subscriptionPhase(stripeStatus: string): SubscriptionPhase {
  switch (stripeStatus) {
    case "active":
    // Trials run in-app, not in Stripe; a Stripe trial still means the plan was bought.
    case "trialing":
      return "active";
    case "past_due":
      return "past_due";
    case "canceled":
    case "unpaid":
    case "paused":
      return "ended";
    default:
      // incomplete, incomplete_expired and any status Stripe adds later.
      return "pending";
  }
}

/** The parts of a Stripe subscription we read. `Stripe.Subscription` satisfies it. */
export type StripeSubscriptionInput = {
  id: string;
  status: string;
  customer: string | { id: string };
  cancel_at_period_end: boolean;
  cancel_at: number | null;
  ended_at: number | null;
  items: {
    data: ReadonlyArray<{ price: { id: string }; quantity?: number; current_period_end: number }>;
  };
};

export type StripeSnapshot = {
  subscriptionId: string;
  customerId: string;
  phase: SubscriptionPhase;
  plan: PaidPlanId;
  interval: BillingInterval;
  seats: number;
  /** When paid access ends or renews: the scheduled cancellation, else the period end. */
  currentPeriodEnd: Date;
  cancelAtPeriodEnd: boolean;
  endedAt: Date | null;
};

const fromUnix = (seconds: number) => new Date(seconds * 1000);

/** Reads plan, interval and seats from the subscription's prices; null if no plan price is ours. */
export function snapshotFromStripe(sub: StripeSubscriptionInput, ids: PriceIds): StripeSnapshot | null {
  let planItem: { plan: PaidPlanId; interval: BillingInterval; periodEnd: number } | null = null;
  let extraSeats = 0;
  for (const item of sub.items.data) {
    const resolved = resolvePriceId(ids, item.price.id);
    if (resolved?.kind === "plan") {
      planItem = { plan: resolved.plan, interval: resolved.interval, periodEnd: item.current_period_end };
    } else if (resolved?.kind === "seat") {
      extraSeats += item.quantity ?? 0;
    }
  }
  if (!planItem) return null;

  const scheduledEnd = sub.cancel_at;
  return {
    subscriptionId: sub.id,
    customerId: typeof sub.customer === "string" ? sub.customer : sub.customer.id,
    phase: subscriptionPhase(sub.status),
    plan: planItem.plan,
    interval: planItem.interval,
    seats: seatsForPlan(planItem.plan, extraSeats),
    currentPeriodEnd: fromUnix(scheduledEnd ?? planItem.periodEnd),
    cancelAtPeriodEnd: sub.cancel_at_period_end || scheduledEnd != null,
    endedAt: sub.ended_at != null ? fromUnix(sub.ended_at) : null,
  };
}

/** The subscription row fields the sync reads and writes. */
export type SubscriptionRowState = {
  plan: PlanId;
  status: BillingStatus;
  interval: BillingInterval | null;
  seats: number;
  trialPlan: PlanId | null;
  trialEndsAt: Date | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  readOnlyPlan: PlanId | null;
  readOnlyUntil: Date | null;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
};

export type BillingSyncAction =
  | "billing.subscription_start"
  | "billing.subscription_update"
  | "billing.payment_failed"
  | "billing.payment_recovered"
  | "billing.subscription_end";

export type SyncPlan = {
  changes: Partial<SubscriptionRowState>;
  /** Audit action for the change, or null when nothing worth auditing happened. */
  action: BillingSyncAction | null;
};

const DAY = 86_400_000;
const NO_CHANGE: SyncPlan = { changes: {}, action: null };

function isPaid(status: BillingStatus): boolean {
  return status === "active" || status === "past_due";
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  return a === b;
}

function diff(row: SubscriptionRowState, next: Partial<SubscriptionRowState>): Partial<SubscriptionRowState> {
  const changes: Partial<SubscriptionRowState> = {};
  for (const key of Object.keys(next) as (keyof SubscriptionRowState)[]) {
    if (!sameValue(row[key], next[key])) Object.assign(changes, { [key]: next[key] });
  }
  return changes;
}

/** Decides what to write to the row for a Stripe snapshot. */
export function planSubscriptionSync(row: SubscriptionRowState, snap: StripeSnapshot, now: Date): SyncPlan {
  if (snap.phase === "pending") {
    // Keep whatever access the workspace has (a trial, say) until the payment goes through.
    return row.stripeCustomerId ? NO_CHANGE : { changes: { stripeCustomerId: snap.customerId }, action: null };
  }

  if (snap.phase === "ended") {
    // Only the subscription that granted the current paid access can end it; once applied,
    // the row is canceled and replays are no-ops. Stale events for older subscriptions, or
    // for a workspace now on a trial, change nothing.
    if (row.stripeSubscriptionId !== snap.subscriptionId || !isPaid(row.status)) return NO_CHANGE;
    const endedAt = snap.endedAt ?? now;
    return {
      changes: diff(row, {
        plan: "free",
        status: "canceled",
        cancelAtPeriodEnd: false,
        currentPeriodEnd: endedAt,
        readOnlyPlan: row.plan === "free" ? snap.plan : row.plan,
        readOnlyUntil: new Date(endedAt.getTime() + READ_ONLY_DAYS_AFTER_DOWNGRADE * DAY),
      }),
      action: "billing.subscription_end",
    };
  }

  const changes = diff(row, {
    plan: snap.plan,
    status: snap.phase,
    interval: snap.interval,
    seats: snap.seats,
    currentPeriodEnd: snap.currentPeriodEnd,
    cancelAtPeriodEnd: snap.cancelAtPeriodEnd,
    stripeCustomerId: snap.customerId,
    stripeSubscriptionId: snap.subscriptionId,
    trialPlan: null,
    trialEndsAt: null,
    readOnlyPlan: null,
    readOnlyUntil: null,
  });
  if (Object.keys(changes).length === 0) return NO_CHANGE;

  const continuing = isPaid(row.status) && row.stripeSubscriptionId === snap.subscriptionId;
  let action: BillingSyncAction = "billing.subscription_update";
  if (!continuing) action = "billing.subscription_start";
  else if (row.status === "active" && snap.phase === "past_due") action = "billing.payment_failed";
  else if (row.status === "past_due" && snap.phase === "active") action = "billing.payment_recovered";
  return { changes, action };
}
