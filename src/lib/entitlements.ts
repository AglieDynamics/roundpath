/**
 * What a workspace may do, from its subscription row. Pure and clock-injected so it can be
 * tested; safe for client and server. Rules from the product spec:
 * - Trials run 14 days with no card; an expired trial is a downgrade.
 * - After a downgrade the workspace is read-only for 90 days, with full export.
 * - past_due keeps access while Stripe retries the payment.
 */
import { PLANS, READ_ONLY_DAYS_AFTER_DOWNGRADE, type PlanId } from "./plans";

export type WorkspaceKind = "founder" | "investor";
export type BillingStatus = "none" | "trialing" | "active" | "past_due" | "canceled";

export type SubscriptionState = {
  plan: PlanId;
  status: BillingStatus;
  seats: number;
  trialPlan: PlanId | null;
  trialEndsAt: Date | null;
  trialUsedAt: Date | null;
  readOnlyPlan: PlanId | null;
  readOnlyUntil: Date | null;
  cancelAtPeriodEnd: boolean;
  currentPeriodEnd: Date | null;
};

export type Feature =
  /** Raise CRM: pipeline, outreach, tasks, submissions, decks, tracked links, data room. */
  | "raise_crm"
  | "evaluate_pro_monthly"
  /** Portfolio: deal pipeline, diligence, positions, founder updates, KPIs. */
  | "portfolio"
  | "hosted_form"
  | "sourcing_all"
  | "multi_vehicle"
  | "lp_reporting"
  | "audit_trail"
  | "api"
  | "embed_form";

const FEATURES: Record<PlanId, readonly Feature[]> = {
  free: [],
  founder_pro: ["raise_crm", "evaluate_pro_monthly"],
  investor_pro: ["portfolio", "hosted_form", "sourcing_all"],
  investor_fund: [
    "portfolio",
    "hosted_form",
    "sourcing_all",
    "multi_vehicle",
    "lp_reporting",
    "audit_trail",
    "api",
    "embed_form",
  ],
};

export type Limits = {
  matchResults: number;
  shortlist: number;
  sourcingResults: number;
  positions: number;
  dataRoomBytes: number;
};

const GB = 1024 ** 3;
const LIMITS: Record<PlanId, Limits> = {
  free: { matchResults: 30, shortlist: 25, sourcingResults: 3, positions: 0, dataRoomBytes: 0 },
  founder_pro: { matchResults: 30, shortlist: 25, sourcingResults: 3, positions: 0, dataRoomBytes: 2 * GB },
  investor_pro: { matchResults: 30, shortlist: 25, sourcingResults: Infinity, positions: 50, dataRoomBytes: 0 },
  investor_fund: { matchResults: 30, shortlist: 25, sourcingResults: Infinity, positions: Infinity, dataRoomBytes: 0 },
};

/** Paid plans a workspace of each kind can hold. */
export const PLANS_FOR_KIND: Record<WorkspaceKind, readonly PlanId[]> = {
  founder: ["founder_pro"],
  investor: ["investor_pro", "investor_fund"],
};

/** Plans that can start a no-card trial (Investor Fund is sold by demo). */
export const TRIAL_PLAN_FOR_KIND: Record<WorkspaceKind, PlanId> = {
  founder: "founder_pro",
  investor: "investor_pro",
};

export type AccessMode = "full" | "read_only" | "free";

export type Access = {
  /** Plan whose features apply (for read-only, the plan the data was created under). */
  plan: PlanId;
  mode: AccessMode;
  status: BillingStatus;
  trial: { plan: PlanId; endsAt: Date; daysLeft: number } | null;
  readOnlyUntil: Date | null;
  canStartTrial: boolean;
  /** Seats the workspace may fill. Null means no limit. */
  seats: number | null;
  limits: Limits;
};

const DAY = 86_400_000;

function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * DAY);
}

function free(sub: SubscriptionState | null): Access {
  return {
    plan: "free",
    mode: "free",
    status: sub?.status ?? "none",
    trial: null,
    readOnlyUntil: null,
    canStartTrial: !sub?.trialUsedAt,
    seats: PLANS.free.seats,
    limits: LIMITS.free,
  };
}

function seatsFor(plan: PlanId, purchased: number): number | null {
  const included = PLANS[plan].seats;
  if (included == null) return null;
  return Math.max(included, purchased);
}

export function computeAccess(sub: SubscriptionState | null, now: Date = new Date()): Access {
  if (!sub) return free(null);

  if (sub.status === "trialing" && sub.trialPlan && sub.trialEndsAt) {
    if (sub.trialEndsAt > now) {
      return {
        plan: sub.trialPlan,
        mode: "full",
        status: "trialing",
        trial: {
          plan: sub.trialPlan,
          endsAt: sub.trialEndsAt,
          daysLeft: Math.max(1, Math.ceil((sub.trialEndsAt.getTime() - now.getTime()) / DAY)),
        },
        readOnlyUntil: null,
        canStartTrial: false,
        seats: seatsFor(sub.trialPlan, sub.seats),
        limits: LIMITS[sub.trialPlan],
      };
    }
    const until = addDays(sub.trialEndsAt, READ_ONLY_DAYS_AFTER_DOWNGRADE);
    if (until > now) return readOnly(sub, sub.trialPlan, until);
    return { ...free(sub), canStartTrial: false };
  }

  if ((sub.status === "active" || sub.status === "past_due") && sub.plan !== "free") {
    return {
      plan: sub.plan,
      mode: "full",
      status: sub.status,
      trial: null,
      readOnlyUntil: null,
      canStartTrial: false,
      seats: seatsFor(sub.plan, sub.seats),
      limits: LIMITS[sub.plan],
    };
  }

  if (sub.readOnlyPlan && sub.readOnlyUntil && sub.readOnlyUntil > now) {
    return readOnly(sub, sub.readOnlyPlan, sub.readOnlyUntil);
  }

  return free(sub);
}

function readOnly(sub: SubscriptionState, plan: PlanId, until: Date): Access {
  return {
    plan,
    mode: "read_only",
    status: sub.status,
    trial: null,
    readOnlyUntil: until,
    canStartTrial: false,
    seats: seatsFor(plan, sub.seats),
    limits: LIMITS[plan],
  };
}

/** The feature's data can be shown (full or read-only access). */
export function canView(access: Access, feature: Feature): boolean {
  return access.mode !== "free" && FEATURES[access.plan].includes(feature);
}

/** The feature can be used to create or change data. */
export function canUse(access: Access, feature: Feature): boolean {
  return access.mode === "full" && FEATURES[access.plan].includes(feature);
}

/** The cheapest plan for a workspace kind that includes a feature, for upgrade prompts. */
export function planWithFeature(kind: WorkspaceKind, feature: Feature): PlanId | null {
  return PLANS_FOR_KIND[kind].find((p) => FEATURES[p].includes(feature)) ?? null;
}
