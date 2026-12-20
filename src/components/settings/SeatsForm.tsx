"use client";

import { useState, useTransition } from "react";
import { changeSubscriptionAction } from "@/app/(app)/w/[slug]/settings/billing/actions";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import type { ActionResult } from "@/lib/action-result";
import { extraSeatPrice, type BillingInterval } from "@/lib/billing/catalog";
import { money } from "@/lib/format";
import s from "./settings.module.css";

/** Extra seats on a live Investor Fund subscription. Stripe prorates the change. */
export function SeatsForm({
  slug,
  extraSeats,
  needed,
  interval,
}: {
  slug: string;
  extraSeats: number;
  needed: number;
  interval: BillingInterval;
}) {
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();
  const errors = result && !result.ok ? (result.fieldErrors ?? {}) : {};
  const price = extraSeatPrice("investor_fund", interval);

  return (
    <form
      className={s.formStack}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        start(async () =>
          setResult(
            await changeSubscriptionAction(slug, {
              plan: "investor_fund",
              interval,
              extraSeats: String(data.get("extraSeats") ?? ""),
            }),
          ),
        );
      }}
    >
      {result && !result.ok ? <Alert tone="error">{result.error}</Alert> : null}
      {result?.ok ? <Alert tone="ok">Seats updated. The change is prorated on your next invoice.</Alert> : null}
      <TextField
        label="Extra seats"
        name="extraSeats"
        className={s.narrow}
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        defaultValue={String(extraSeats)}
        required
        hint={`${money(price)} per seat per ${interval}. Your team needs at least ${needed}.`}
        error={errors.extraSeats}
      />
      <div>
        <Button type="submit" variant="secondary" disabled={pending} aria-busy={pending}>
          {pending ? "Updating seats…" : "Update seats"}
        </Button>
      </div>
    </form>
  );
}
