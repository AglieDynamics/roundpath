import type { Metadata } from "next";
import { Suspense } from "react";
import { ManageBillingButton } from "@/components/settings/ManageBillingButton";
import { PlanPicker } from "@/components/settings/PlanPicker";
import { SeatsForm } from "@/components/settings/SeatsForm";
import s from "@/components/settings/settings.module.css";
import { ButtonLink } from "@/components/ui/Button";
import { Card, PageHeader, Pill, Stack, type Tone } from "@/components/ui/Layout";
import { StartTrialButton } from "@/components/ui/StartTrialButton";
import { Alert, PageSkeleton } from "@/components/ui/States";
import { extraSeatsNeeded, isPaidPlan, plansForKind, seatsForPlan, type BillingInterval, type PaidPlanId } from "@/lib/billing/catalog";
import { BILLING_STATE_LABEL, billingState, type BillingState } from "@/lib/billing/status";
import { checkoutAvailability, checkoutPrices, stripeConnected } from "@/lib/billing/stripe";
import { getSubscriptionRow, type SubscriptionRow } from "@/lib/billing/subscriptions";
import { TRIAL_PLAN_FOR_KIND, type Access } from "@/lib/entitlements";
import { date } from "@/lib/format";
import { seatUsage, type SeatUsage } from "@/lib/members/membership";
import { PLANS, READ_ONLY_DAYS_AFTER_DOWNGRADE, TRIAL_DAYS } from "@/lib/plans";
import { hasRole, requireWorkspace, type WorkspaceContext } from "@/lib/session";

export const metadata: Metadata = { title: "Billing" };

const STATE_TONE: Record<BillingState, Tone> = {
  trial: "accent",
  active: "ok",
  canceling: "warn",
  past_due: "danger",
  read_only: "warn",
  free: "neutral",
};

type LiveSubscription = { plan: PaidPlanId; interval: BillingInterval; extraSeats: number };

/** The Stripe subscription that currently grants access, if any. */
function liveSubscription(row: SubscriptionRow | null): LiveSubscription | null {
  if (!row?.stripeSubscriptionId || !row.interval || !isPaidPlan(row.plan)) return null;
  if (row.status !== "active" && row.status !== "past_due") return null;
  const included = seatsForPlan(row.plan, 0);
  return { plan: row.plan, interval: row.interval, extraSeats: Math.max(0, row.seats - included) };
}

/**
 * What the plan's state means, in a sentence. "Manage billing" is named only when the button is
 * on the page; a plan with no Stripe subscription says nothing is billed.
 */
function statusDetail(
  state: BillingState,
  ctx: WorkspaceContext,
  row: SubscriptionRow | null,
  live: LiveSubscription | null,
  canManage: boolean,
): string {
  const { access } = ctx;
  const planName = PLANS[access.plan].name;
  switch (state) {
    case "trial":
      return `Full ${planName} access until ${date(access.trial?.endsAt)}. Choose a plan before then to keep it; after the trial the workspace stays readable for ${READ_ONLY_DAYS_AFTER_DOWNGRADE} days.`;
    case "active":
      if (!live) return `${planName} is active without a Stripe subscription, so nothing is billed here.`;
      return `Billed ${live.interval === "year" ? "annually" : "monthly"} through Stripe.${canManage ? " Invoices, payment method and cancellation are in Manage billing." : ""}`;
    case "canceling":
      return `Your plan stays active until ${date(row?.currentPeriodEnd)}. After that the workspace is read-only for ${READ_ONLY_DAYS_AFTER_DOWNGRADE} days, with full export.`;
    case "past_due":
      return canManage
        ? "Your last payment didn’t go through. Stripe will try again; update your payment method in Manage billing to keep full access."
        : "Your last payment didn’t go through. Stripe will try again; an owner can update the payment method here to keep full access.";
    case "read_only":
      return `Your ${planName} plan has ended. Everything stays visible and exportable until ${date(access.readOnlyUntil)}. Choose a plan to make changes again.`;
    case "free":
      return access.canStartTrial
        ? `Try ${PLANS[TRIAL_PLAN_FOR_KIND[ctx.workspace.kind]].name} free for ${TRIAL_DAYS} days. No card needed.`
        : "The directory, Match, Shortlist and Evaluate Snapshot are free. Choose a plan below for the rest.";
  }
}

function dateFact(state: BillingState, access: Access, row: SubscriptionRow | null): { label: string; value: string } | null {
  // Period dates come from Stripe; a plan without a billing period has none to show.
  const periodEnd = row?.currentPeriodEnd ?? null;
  switch (state) {
    case "trial":
      return { label: "Trial ends", value: date(access.trial?.endsAt) };
    case "active":
      return periodEnd ? { label: "Renews on", value: date(periodEnd) } : null;
    case "canceling":
      return periodEnd ? { label: "Ends on", value: date(periodEnd) } : null;
    case "past_due":
      return periodEnd ? { label: "Period ends", value: date(periodEnd) } : null;
    case "read_only":
      return { label: "Read-only until", value: date(access.readOnlyUntil) };
    case "free":
      return null;
  }
}

function seatFact(access: Access, usage: SeatUsage): string {
  const pending = usage.pendingInvites > 0 ? ` (+${usage.pendingInvites} invited)` : "";
  if (access.seats == null) return `${usage.members} used, no limit${pending}`;
  return `${usage.members} of ${access.seats} used${pending}`;
}

function CheckoutNotice({ slug, result, live }: { slug: string; result: string | undefined; live: LiveSubscription | null }) {
  if (result === "canceled") return <Alert>Checkout canceled. Nothing was charged.</Alert>;
  if (result !== "success") return null;
  if (live) {
    return (
      <Alert tone="ok" title={`You’re on ${PLANS[live.plan].name}`}>
        Thanks. Invoices and your payment method are in Manage billing.
      </Alert>
    );
  }
  return (
    <Alert title="Checkout complete">
      <Stack tight>
        <span>Stripe is confirming your subscription. This usually takes a few seconds.</span>
        <span>
          <ButtonLink href={`/w/${slug}/settings/billing?checkout=success`} variant="secondary" size="small">
            Refresh
          </ButtonLink>
        </span>
      </Stack>
    </Alert>
  );
}

async function Billing({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  const { checkout } = await searchParams;
  const [row, usage] = await Promise.all([getSubscriptionRow(ctx.workspace.id), seatUsage(ctx.workspace.id, new Date())]);

  const { access } = ctx;
  const isOwner = hasRole(ctx, "owner");
  const live = liveSubscription(row);
  const state = billingState(access, row?.cancelAtPeriodEnd ?? false);
  const fact = dateFact(state, access, row);
  const availability = checkoutAvailability();
  const planOptions = plansForKind(ctx.workspace.kind).map((id) => ({ id, available: availability[id] }));
  const allOnSale = planOptions.every((p) => p.available.month && p.available.year);
  const anyOnSale = planOptions.some((p) => p.available.month || p.available.year);
  const canManage = isOwner && stripeConnected() && Boolean(row?.stripeCustomerId);
  const seatsInUse = usage.members + usage.pendingInvites;
  // The paid plan the workspace is on (Stripe or not), so its card reads "Current plan".
  const currentPlan = live?.plan ?? (access.mode === "full" && !access.trial && isPaidPlan(access.plan) ? access.plan : null);
  const canChangeSeats =
    isOwner && live?.plan === "investor_fund" && checkoutPrices("investor_fund", live.interval)?.seatPriceId != null;

  return (
    <>
      <PageHeader title="Billing" description={`Plan, seats and payments for ${ctx.workspace.name}.`} />
      <Stack>
        <CheckoutNotice slug={slug} result={typeof checkout === "string" ? checkout : undefined} live={live} />
        {isOwner && !allOnSale ? (
          <Alert title={anyOnSale ? "Some plans aren’t on sale yet" : "Card payments aren’t connected yet"}>
            Plans can be bought here once Stripe is set up for them; until then their “Choose plan” button stays off.
            {access.canStartTrial ? " Free trials work now." : ""}
          </Alert>
        ) : null}

        <Card className={s.current}>
          <div className={s.currentHead}>
            <div>
              <h2>
                {PLANS[access.plan].name}
                <Pill tone={STATE_TONE[state]}>{BILLING_STATE_LABEL[state]}</Pill>
              </h2>
              <p>{statusDetail(state, ctx, row, live, canManage)}</p>
            </div>
            {isOwner && (access.canStartTrial || canManage) ? (
              <div className={s.actionWrap}>
                {access.canStartTrial ? <StartTrialButton slug={slug} /> : null}
                {canManage ? <ManageBillingButton slug={slug} /> : null}
              </div>
            ) : null}
          </div>
          <dl className={s.facts}>
            <div>
              <dt>Billing</dt>
              <dd>{live ? (live.interval === "year" ? "Annual" : "Monthly") : access.trial ? "Trial, no card" : "Nothing billed"}</dd>
            </div>
            <div>
              <dt>Seats</dt>
              <dd className="num">{seatFact(access, usage)}</dd>
            </div>
            {fact ? (
              <div>
                <dt>{fact.label}</dt>
                <dd className="num">{fact.value}</dd>
              </div>
            ) : null}
          </dl>
        </Card>

        {canChangeSeats && live ? (
          <Card title="Seats">
            <Stack tight>
              <p className={s.muted}>
                Investor Fund includes {PLANS.investor_fund.seats} seats. Add seats before inviting more people, or
                remove extra ones you no longer need.
              </p>
              <SeatsForm
                slug={slug}
                extraSeats={live.extraSeats}
                needed={extraSeatsNeeded("investor_fund", seatsInUse)}
                interval={live.interval}
              />
            </Stack>
          </Card>
        ) : null}

        {!isOwner ? <Alert>Only an owner can start a trial, change the plan or update billing details.</Alert> : null}

        <PlanPicker
          slug={slug}
          plans={planOptions}
          isOwner={isOwner}
          subscription={live}
          currentPlan={currentPlan}
          trialPlan={access.trial?.plan ?? null}
          seatsInUse={seatsInUse}
          demoPrefill={{ name: ctx.user.name, email: ctx.user.email, firm: ctx.workspace.name }}
        />
      </Stack>
    </>
  );
}

export default function BillingPage({ params, searchParams }: PageProps<"/w/[slug]/settings/billing">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Billing params={params} searchParams={searchParams} />
    </Suspense>
  );
}
