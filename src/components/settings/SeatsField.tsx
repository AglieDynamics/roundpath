"use client";

import { TextField } from "@/components/ui/Field";
import { subscriptionTotal, type BillingInterval, type PaidPlanId } from "@/lib/billing/catalog";
import { DASH, moneyExact } from "@/lib/format";
import { PLANS } from "@/lib/plans";
import s from "./settings.module.css";

/** Whole number typed into a seats field, or null while it isn't one. */
export function parseSeats(value: string): number | null {
  const trimmed = value.trim();
  return /^\d+$/.test(trimmed) ? Number(trimmed) : null;
}

/** Extra-seat input for Investor Fund, with the total it adds up to. */
export function SeatsField({
  name,
  plan,
  interval,
  value,
  onChange,
  seatsInUse,
  error,
  disabled,
}: {
  name: string;
  plan: PaidPlanId;
  interval: BillingInterval;
  value: string;
  onChange: (value: string) => void;
  seatsInUse: number;
  error?: string;
  disabled?: boolean;
}) {
  const count = parseSeats(value);
  const included = PLANS[plan].seats ?? 0;
  const people = seatsInUse === 1 ? "1 person is a member or invited" : `${seatsInUse} people are members or invited`;
  return (
    <div className={s.seatBox}>
      <TextField
        label="Extra seats"
        name={name}
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        hint={`${included} seats included. ${people}.`}
        error={error}
      />
      <p className={s.total}>
        <span>Total before VAT</span>
        <b className="num">{count == null ? DASH : `${moneyExact(subscriptionTotal(plan, interval, count))} per ${interval}`}</b>
      </p>
    </div>
  );
}
