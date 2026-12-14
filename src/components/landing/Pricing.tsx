"use client";

import Link from "next/link";
import { useState } from "react";
import { annualPrice, PLANS, PREMIUM_REVIEW_PRICES, type PlanDefinition } from "@/lib/plans";
import s from "./landing.module.css";

type Billing = "month" | "year";

const ORDER = [PLANS.free, PLANS.founder_pro, PLANS.investor_pro, PLANS.investor_fund];

const euro = (n: number) => `€${n.toLocaleString("en-GB")}`;

function trialNote(plan: PlanDefinition): string {
  if (plan.trial === "14_days") return "14-day trial, no card";
  if (plan.trial === "demo") return "By demo";
  return "Free forever";
}

export function Pricing() {
  const [billing, setBilling] = useState<Billing>("month");

  return (
    <>
      <div className={s.pricingHead}>
        <div>
          <p className={s.kicker}>Pricing</p>
          <h2 id="pricing-title" className={s.h2}>
            Free to start. Pay for the workspace you run.
          </h2>
          <p className={s.lead}>
            The directory, Match, Shortlist and Evaluate Snapshot stay free. Anything that stores your own
            pipeline, documents or portfolio sits on a paid plan.
          </p>
        </div>
        <div className={s.toggle} role="group" aria-label="Billing period">
          <button type="button" aria-pressed={billing === "month"} onClick={() => setBilling("month")}>
            Monthly
          </button>
          <button type="button" aria-pressed={billing === "year"} onClick={() => setBilling("year")}>
            Annual<small>2 months free</small>
          </button>
        </div>
      </div>

      <div className={s.plans}>
        {ORDER.map((plan) => {
          const yearly = billing === "year";
          const price = yearly ? annualPrice(plan) : plan.monthly;
          const seatPrice = plan.extraSeatMonthly
            ? yearly
              ? plan.extraSeatMonthly * 10
              : plan.extraSeatMonthly
            : null;
          return (
            <article key={plan.id} className={plan.id === "founder_pro" ? s.planHl : s.plan} aria-labelledby={`plan-${plan.id}`}>
              <div>
                <h3 id={`plan-${plan.id}`} className={s.planName}>
                  {plan.name}
                </h3>
                <p className={s.planFor}>{plan.forWhom}</p>
              </div>
              <p className={s.price}>
                {euro(price)}
                <small>{plan.monthly === 0 ? "" : yearly ? " / year" : " / month"}</small>
              </p>
              <p className={s.note}>
                {trialNote(plan)}
                {plan.seats ? ` · ${plan.seats} seat${plan.seats > 1 ? "s" : ""}` : " · your whole team"}
                {seatPrice ? `, then ${euro(seatPrice)} per extra seat` : ""}
              </p>
              <ul>
                {plan.features.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
              {plan.trial === "demo" ? (
                <a href="#demo" className={s.btn}>
                  Book a demo
                </a>
              ) : (
                <Link href="/sign-up?next=%2Fapp" className={plan.id === "free" ? s.btnGhost : s.btn}>
                  {plan.trial === "14_days" ? "Start a 14-day trial" : "Create a free account"}
                </Link>
              )}
            </article>
          );
        })}
      </div>

      <section className={s.premium} aria-labelledby="premium-title">
        <div>
          <h3 id="premium-title">Premium evaluation, per order</h3>
          <p className={s.small}>
            On any plan. Signed through all six human review gates, with reviewer Q&amp;A. Paid once.
          </p>
        </div>
        <div className={s.premiumPrices}>
          {PREMIUM_REVIEW_PRICES.map((p) => (
            <div key={p.stage}>
              <b>{euro(p.price)}</b>
              <span>{p.stage}</span>
            </div>
          ))}
        </div>
      </section>

      <ul className={s.wallRules}>
        <li>
          <b>Soft wall, never a blank page</b>
          Locked features show a preview of your own data with an upgrade button.
        </li>
        <li>
          <b>Your data stays yours</b>
          After a downgrade the workspace is read-only for 90 days, with a full CSV and PDF export.
        </li>
        <li>
          <b>Evaluations are paid once</b>
          Snapshot is free, Pro comes with Founder Pro, Premium is bought per order.
        </li>
      </ul>
      <p className={`${s.small} ${s.priceNote}`}>
        Introductory prices in EUR, excluding VAT, while we test with early customers. They may change before
        general launch.
      </p>
    </>
  );
}
