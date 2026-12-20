/**
 * Who counts as an independent party behind an investor's outcomes. Pure, so the rule is
 * unit-tested; the rollup reads each source workspace's standing (sources.ts) and keys the
 * party per investor (dedupe.ts).
 *
 * The evidence threshold counts parties, not workspaces, so no one can meet it alone:
 * - a party is a person, the workspace's owner (its earliest owner member), so several
 *   workspaces owned by one person are one party;
 * - only founder workspaces on a paid plan count: status active or past_due on a plan other
 *   than Free, the paid case of entitlements' computeAccess. Trials need no card, so a trial
 *   workspace does not count;
 * - investor workspaces never count: their deals and applications are the investor's own
 *   record, which it could subtract from what is published to read what founders recorded.
 * Outcomes from contributors that do not count are still recorded and count as outcomes.
 */
import type { BillingStatus, WorkspaceKind } from "@/lib/entitlements";
import type { PlanId } from "@/lib/plans";

export type ContributorStanding = {
  workspaceKind: WorkspaceKind;
  /** Null when the workspace has no subscription row. */
  subscription: { plan: PlanId; status: BillingStatus } | null;
  /** The user id of the workspace's earliest owner member, or null when it has none. */
  ownerId: string | null;
};

const PAYING_STATUSES: ReadonlySet<BillingStatus> = new Set(["active", "past_due"]);

export function isPayingSubscription(subscription: ContributorStanding["subscription"]): boolean {
  return subscription !== null && subscription.plan !== "free" && PAYING_STATUSES.has(subscription.status);
}

/** The party a contributor counts as (its owner's user id), or null when it does not count. */
export function countedParty({ workspaceKind, subscription, ownerId }: ContributorStanding): string | null {
  if (workspaceKind !== "founder" || !isPayingSubscription(subscription)) return null;
  return ownerId;
}
