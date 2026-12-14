"use client";

import { useState, type FormEvent } from "react";
import { startCheckoutAction } from "@/app/(app)/w/[slug]/settings/billing/actions";
import { Button } from "@/components/ui/Button";
import { Pill } from "@/components/ui/Layout";
import { Alert } from "@/components/ui/States";
import {
  extraSeatPrice,
  extraSeatsNeeded,
  planPrice,
  sellsExtraSeats,
  type BillingInterval,
  type PaidPlanId,
} from "@/lib/billing/catalog";
import { money } from "@/lib/format";
import { ANNUAL_MONTHS_CHARGED, PLANS, type PlanDefinition, type PlanId } from "@/lib/plans";
import { DemoRequestDialog } from "./DemoRequestDialog";
import { SeatsField } from "./SeatsField";
import s from "./settings.module.css";
import { SwitchPlanDialog } from "./SwitchPlanDialog";
import { useRedirectAction } from "./use-redirect-action";

export type PlanOption = { id: PaidPlanId; available: Record<BillingInterval, boolean> };

type Props = {
  slug: string;
  plans: PlanOption[];
  isOwner: boolean;
  /** The workspace's live Stripe subscription; plan cards then switch it instead of checking out. */
  subscription: { plan: PaidPlanId; interval: BillingInterval; extraSeats: number } | null;
  /** The paid plan the workspace is on, with or without a Stripe subscription. */
  currentPlan: PaidPlanId | null;
  trialPlan: PlanId | null;
  /** People who are members or invited, for Investor Fund seat counts. */
  seatsInUse: number;
  demoPrefill: { name: string; email: string; firm: string };
};

const FREE_MONTHS = 12 - ANNUAL_MONTHS_CHARGED;

function seatNote(plan: PlanDefinition, interval: BillingInterval): string {
  if (plan.seats == null) return "Your whole team, no seat limit.";
  const extra = extraSeatPrice(plan.id, interval);
  if (extra == null) return `${plan.seats} seat${plan.seats === 1 ? "" : "s"}.`;
  return `${plan.seats} seats included, then ${money(extra)} per extra seat per ${interval}.`;
}

function CheckoutForm({
  slug,
  plan,
  interval,
  available,
  seatsInUse,
}: {
  slug: string;
  plan: PaidPlanId;
  interval: BillingInterval;
  available: boolean;
  seatsInUse: number;
}) {
  const withSeats = sellsExtraSeats(plan);
  const [seats, setSeats] = useState(() => String(extraSeatsNeeded(plan, seatsInUse)));
  const { busy, failure, run } = useRedirectAction();

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    run(() => startCheckoutAction(slug, { plan, interval, extraSeats: withSeats ? seats : "0" }));
  };

  return (
    <form className={s.formStack} onSubmit={submit}>
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}
      {withSeats ? (
        <SeatsField
          name={`checkoutSeats-${plan}`}
          plan={plan}
          interval={interval}
          value={seats}
          onChange={setSeats}
          seatsInUse={seatsInUse}
          disabled={!available}
          error={failure?.fieldErrors?.extraSeats}
        />
      ) : null}
      <Button type="submit" disabled={!available || busy} aria-busy={busy}>
        {busy ? "Opening checkout…" : "Choose plan"}
      </Button>
    </form>
  );
}

export function PlanPicker({ slug, plans, isOwner, subscription, currentPlan, trialPlan, seatsInUse, demoPrefill }: Props) {
  const [period, setPeriod] = useState<BillingInterval>(subscription?.interval ?? "month");

  return (
    <section aria-labelledby="plans-title">
      <div className={s.plansHead}>
        <div>
          <h2 id="plans-title">Plans</h2>
          <p>Prices in euros, excluding VAT. Stripe adds VAT at checkout where it applies.</p>
        </div>
        <div className={s.toggle} role="group" aria-label="Billing period">
          <button type="button" aria-pressed={period === "month"} onClick={() => setPeriod("month")}>
            Monthly
          </button>
          <button type="button" aria-pressed={period === "year"} onClick={() => setPeriod("year")}>
            Annual<small>{FREE_MONTHS} months free</small>
          </button>
        </div>
      </div>

      <div className={s.planGrid}>
        {plans.map((option) => {
          const plan = PLANS[option.id];
          const isCurrent = currentPlan === option.id;
          // Without a Stripe subscription there is no billing period to switch, so either toggle is the current plan.
          const isCurrentPrice = isCurrent && (subscription === null || subscription.interval === period);
          return (
            <article key={option.id} className={isCurrent ? s.planCurrent : s.plan} aria-labelledby={`plan-${option.id}`}>
              <div className={s.planTop}>
                <div>
                  <h3 id={`plan-${option.id}`}>{plan.name}</h3>
                  <p>{plan.forWhom}</p>
                </div>
                {isCurrent ? <Pill tone="accent">Current plan</Pill> : null}
                {!isCurrent && trialPlan === option.id ? <Pill tone="accent">On trial</Pill> : null}
              </div>
              <div>
                <p className={s.price}>
                  <span className="num">{money(planPrice(option.id, period))}</span>
                  <small>per {period}</small>
                </p>
                <p className={s.priceNote}>{seatNote(plan, period)}</p>
              </div>
              <ul className={s.features}>
                {plan.features.map((feature) => (
                  <li key={feature}>{feature}</li>
                ))}
              </ul>
              <div className={s.planFoot}>
                {isOwner && isCurrentPrice ? <Button disabled>Your current plan</Button> : null}
                {isOwner && subscription && !isCurrentPrice ? (
                  <SwitchPlanDialog
                    slug={slug}
                    target={{ plan: option.id, interval: period }}
                    label={isCurrent ? `Switch to ${period === "year" ? "annual" : "monthly"} billing` : `Switch to ${plan.name}`}
                    available={option.available[period]}
                    seatsInUse={seatsInUse}
                    defaultExtraSeats={Math.max(
                      isCurrent ? subscription.extraSeats : 0,
                      extraSeatsNeeded(option.id, seatsInUse),
                    )}
                  />
                ) : null}
                {isOwner && !subscription && !isCurrent ? (
                  <CheckoutForm
                    slug={slug}
                    plan={option.id}
                    interval={period}
                    available={option.available[period]}
                    seatsInUse={seatsInUse}
                  />
                ) : null}
                {plan.trial === "demo" ? <DemoRequestDialog slug={slug} prefill={demoPrefill} /> : null}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
