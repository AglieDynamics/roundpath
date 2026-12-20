"use client";

import { useState, useTransition, type FormEvent } from "react";
import { changeSubscriptionAction } from "@/app/(app)/w/[slug]/settings/billing/actions";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Alert } from "@/components/ui/States";
import type { ActionResult } from "@/lib/action-result";
import { planPrice, sellsExtraSeats, type BillingInterval, type PaidPlanId } from "@/lib/billing/catalog";
import { moneyExact } from "@/lib/format";
import { PLANS } from "@/lib/plans";
import { SeatsField } from "./SeatsField";
import s from "./settings.module.css";

type Target = { plan: PaidPlanId; interval: BillingInterval };

function SwitchForm({
  slug,
  target,
  seatsInUse,
  defaultExtraSeats,
  onDone,
}: {
  slug: string;
  target: Target;
  seatsInUse: number;
  defaultExtraSeats: number;
  onDone: () => void;
}) {
  const withSeats = sellsExtraSeats(target.plan);
  const [seats, setSeats] = useState(String(defaultExtraSeats));
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    start(async () => {
      const next = await changeSubscriptionAction(slug, { ...target, extraSeats: withSeats ? seats : "0" });
      if (next.ok) onDone();
      else setResult(next);
    });
  };

  return (
    <form className={s.formStack} onSubmit={submit}>
      {result && !result.ok ? <Alert tone="error">{result.error}</Alert> : null}
      {withSeats ? (
        <SeatsField
          name="switchSeats"
          plan={target.plan}
          interval={target.interval}
          value={seats}
          onChange={setSeats}
          seatsInUse={seatsInUse}
          error={result && !result.ok ? result.fieldErrors?.extraSeats : undefined}
        />
      ) : (
        <p>
          You’ll pay <b className="num">{moneyExact(planPrice(target.plan, target.interval))}</b> per {target.interval} before
          VAT.
        </p>
      )}
      <p className={s.muted}>The change applies now, and Stripe prorates the difference against what you’ve already paid.</p>
      <div className={s.dialogActions}>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Switching…" : "Switch plan"}
        </Button>
      </div>
    </form>
  );
}

/** Moves a live subscription to another plan or billing period, after a confirmation. */
export function SwitchPlanDialog({
  slug,
  target,
  label,
  available,
  seatsInUse,
  defaultExtraSeats,
}: {
  slug: string;
  target: Target;
  label: string;
  available: boolean;
  seatsInUse: number;
  defaultExtraSeats: number;
}) {
  const [open, setOpen] = useState(false);
  const period = target.interval === "year" ? "annual" : "monthly";
  return (
    <>
      <Button variant="secondary" disabled={!available} onClick={() => setOpen(true)}>
        {label}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`Switch to ${PLANS[target.plan].name}, ${period}`}>
        <SwitchForm
          slug={slug}
          target={target}
          seatsInUse={seatsInUse}
          defaultExtraSeats={defaultExtraSeats}
          onDone={() => setOpen(false)}
        />
      </Dialog>
    </>
  );
}
