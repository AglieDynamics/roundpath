/**
 * Billing catalogue: how our plans map to Stripe prices and seats. Pure, so it is safe for
 * client and server and covered by unit tests. Price ids come from the environment on the
 * server (see ./stripe.ts) and are passed in.
 */
import { PLANS_FOR_KIND, type WorkspaceKind } from "@/lib/entitlements";
import { annualPrice, ANNUAL_MONTHS_CHARGED, PLANS, type PlanId } from "@/lib/plans";

export type PaidPlanId = Exclude<PlanId, "free">;
export type BillingInterval = "month" | "year";

export const BILLING_INTERVALS = ["month", "year"] as const satisfies readonly BillingInterval[];
export const PAID_PLANS = ["founder_pro", "investor_pro", "investor_fund"] as const satisfies readonly PaidPlanId[];

/** Most extra seats one checkout or seat change can buy; larger teams talk to sales. */
export const MAX_EXTRA_SEATS = 200;

type IntervalPrices = Record<BillingInterval, string | undefined>;

/** Stripe price ids per plan and interval, plus the Investor Fund extra-seat price. */
export type PriceIds = {
  plans: Record<PaidPlanId, IntervalPrices>;
  seat: IntervalPrices;
};

export type ResolvedPrice =
  | { kind: "plan"; plan: PaidPlanId; interval: BillingInterval }
  | { kind: "seat"; interval: BillingInterval };

export function isPaidPlan(plan: PlanId): plan is PaidPlanId {
  return plan !== "free";
}

export function planPriceId(ids: PriceIds, plan: PaidPlanId, interval: BillingInterval): string | null {
  return ids.plans[plan][interval] ?? null;
}

export function seatPriceId(ids: PriceIds, interval: BillingInterval): string | null {
  return ids.seat[interval] ?? null;
}

/** Maps a Stripe price id back to the plan or seat it bills, or null for unknown prices. */
export function resolvePriceId(ids: PriceIds, priceId: string): ResolvedPrice | null {
  for (const plan of PAID_PLANS) {
    for (const interval of BILLING_INTERVALS) {
      if (ids.plans[plan][interval] === priceId) return { kind: "plan", plan, interval };
    }
  }
  for (const interval of BILLING_INTERVALS) {
    if (ids.seat[interval] === priceId) return { kind: "seat", interval };
  }
  return null;
}

/** Plans a workspace of this kind can buy at checkout. */
export function plansForKind(kind: WorkspaceKind): PaidPlanId[] {
  return PLANS_FOR_KIND[kind].filter(isPaidPlan);
}

/** Whether the plan sells extra seats on top of the ones it includes. */
export function sellsExtraSeats(plan: PlanId): boolean {
  return PLANS[plan].extraSeatMonthly != null;
}

/**
 * The `seats` value stored on the subscription row: included seats plus purchased extras.
 * Plans without a seat limit store 1, which entitlements ignore.
 */
export function seatsForPlan(plan: PlanId, extraSeats: number): number {
  const included = PLANS[plan].seats;
  if (included == null) return 1;
  return included + (sellsExtraSeats(plan) ? Math.max(0, extraSeats) : 0);
}

/** Extra seats a team of `seatsInUse` people needs on this plan. */
export function extraSeatsNeeded(plan: PlanId, seatsInUse: number): number {
  const included = PLANS[plan].seats;
  if (included == null || !sellsExtraSeats(plan)) return 0;
  return Math.max(0, seatsInUse - included);
}

/**
 * Why `plan` with `extraSeats` can't hold `seatsInUse` people (members plus open invites),
 * or null when it can.
 */
export function seatShortfall(plan: PlanId, extraSeats: number, seatsInUse: number): string | null {
  const included = PLANS[plan].seats;
  if (included == null || seatsInUse <= seatsForPlan(plan, extraSeats)) return null;
  const people = `${seatsInUse} people are members or invited`;
  if (!sellsExtraSeats(plan)) {
    return `${PLANS[plan].name} includes ${included} seat${included === 1 ? "" : "s"}, and ${people}. Remove people or revoke invites first.`;
  }
  const needed = extraSeatsNeeded(plan, seatsInUse);
  return `${people}, so add at least ${needed} extra seat${needed === 1 ? "" : "s"}.`;
}

/** Price of the plan for one billing interval, in euros excluding VAT. */
export function planPrice(plan: PlanId, interval: BillingInterval): number {
  const def = PLANS[plan];
  return interval === "year" ? annualPrice(def) : def.monthly;
}

/** Price of one extra seat for one billing interval, or null when the plan sells none. */
export function extraSeatPrice(plan: PlanId, interval: BillingInterval): number | null {
  const monthly = PLANS[plan].extraSeatMonthly;
  if (monthly == null) return null;
  return interval === "year" ? monthly * ANNUAL_MONTHS_CHARGED : monthly;
}

/** Total per interval for a plan with extra seats, in euros excluding VAT. */
export function subscriptionTotal(plan: PlanId, interval: BillingInterval, extraSeats: number): number {
  return planPrice(plan, interval) + (extraSeatPrice(plan, interval) ?? 0) * Math.max(0, extraSeats);
}
