/** The billing state a workspace is in, for status labels. Pure; safe for client and server. */
import type { Access } from "@/lib/entitlements";
import { PLANS } from "@/lib/plans";

export type BillingState = "trial" | "active" | "canceling" | "past_due" | "read_only" | "free";

export function billingState(access: Access, cancelAtPeriodEnd: boolean): BillingState {
  if (access.mode === "read_only") return "read_only";
  if (access.mode === "free") return "free";
  if (access.trial) return "trial";
  if (access.status === "past_due") return "past_due";
  return cancelAtPeriodEnd ? "canceling" : "active";
}

export const BILLING_STATE_LABEL: Record<BillingState, string> = {
  trial: "Trial",
  active: "Active",
  canceling: "Cancels at period end",
  past_due: "Payment failed",
  read_only: "Read-only",
  free: "Free",
};

/** One-line plan summary, e.g. "Founder Pro trial · 9 days left". */
export function planSummary(access: Access): string {
  if (access.mode === "read_only") return `Read-only (${PLANS[access.plan].name} ended)`;
  if (access.trial) {
    const days = access.trial.daysLeft;
    return `${PLANS[access.trial.plan].name} trial · ${days} day${days === 1 ? "" : "s"} left`;
  }
  return `${PLANS[access.plan].name} plan`;
}
