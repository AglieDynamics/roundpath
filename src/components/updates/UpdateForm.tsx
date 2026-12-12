"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { submitUpdateAction } from "@/app/u/[slug]/actions";
import { Button } from "@/components/ui/Button";
import { SelectField, TextAreaField, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import type { FieldErrors } from "@/lib/action-result";
import { date, parseAmount } from "@/lib/format";
import {
  ASKS_MAX,
  EDIT_WINDOW_DAYS,
  HIGHLIGHTS_MAX,
  computeRunway,
  periodLabel,
  runwayLabel,
} from "@/lib/portfolio/updates-rules";
import { CURRENCIES } from "@/lib/taxonomy";
import s from "./updates.module.css";

export type UpdateValues = {
  currency: string;
  mrr: number | null;
  burn: number | null;
  cash: number | null;
  runwayMonths: number | null;
  headcount: number | null;
  highlights: string | null;
  asks: string | null;
  submittedByEmail: string | null;
};

type Failure = { error: string; fieldErrors: FieldErrors };

const text = (v: number | null | undefined) => (v == null ? "" : String(v));

/**
 * The founder's monthly update. Picking another month reloads the page for that month, so a
 * month that already has an update shows it (to its sender) or explains why it can't change.
 * Render it with `key={period}` so each month starts from its own values.
 */
export function UpdateForm({
  slug,
  investor,
  period,
  periods,
  defaultCurrency,
  existing,
  locked,
}: {
  slug: string;
  investor: string;
  period: string;
  periods: string[];
  defaultCurrency: string;
  /** This browser sent the month's update and may still edit it. */
  existing: UpdateValues | null;
  /** The month has an update this browser can't edit: when it was sent. */
  locked: Date | null;
}) {
  const router = useRouter();
  const [switching, startSwitch] = useTransition();
  const [pending, start] = useTransition();
  const [failure, setFailure] = useState<Failure | null>(null);
  const [sent, setSent] = useState<{ edited: boolean } | null>(null);
  const [cash, setCash] = useState(text(existing?.cash));
  const [burn, setBurn] = useState(text(existing?.burn));
  const computed = computeRunway(parseAmount(cash), parseAmount(burn));
  const errors = failure?.fieldErrors ?? {};
  const month = periodLabel(period);

  const periodField = (
    <SelectField
      label="Month"
      name="period"
      value={period}
      disabled={switching}
      onChange={(e) => {
        const next = e.currentTarget.value;
        startSwitch(() => router.replace(`/u/${slug}?period=${next}`, { scroll: false }));
      }}
      options={periods.map((p) => ({ value: p, label: periodLabel(p) }))}
      hint="Usually last month."
      error={errors.period}
    />
  );

  if (sent) {
    return (
      <div className={s.done} role="status">
        <Alert tone="ok" title={sent.edited ? `${month} update saved` : `Thanks: ${investor} has your ${month} update`}>
          You can change it from this browser for {EDIT_WINDOW_DAYS} days after you first sent it.
        </Alert>
        <Button variant="secondary" onClick={() => setSent(null)}>
          Change this update
        </Button>
      </div>
    );
  }

  if (locked) {
    return (
      <div className={s.form}>
        {periodField}
        <Alert tone="info" title={`${month} is already in`}>
          An update for {month} was sent on {date(locked)}. Only the person who sent it can change it, from the same browser,
          within {EDIT_WINDOW_DAYS} days. Pick another month, or tell {investor} what changed.
        </Alert>
      </div>
    );
  }

  return (
    <form
      className={s.form}
      aria-busy={switching}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const value = (name: string) => {
          const v = data.get(name);
          return typeof v === "string" ? v : "";
        };
        start(async () => {
          const result = await submitUpdateAction(slug, {
            period,
            currency: value("currency"),
            mrr: value("mrr"),
            burn,
            cash,
            runwayMonths: value("runwayMonths"),
            headcount: value("headcount"),
            highlights: value("highlights"),
            asks: value("asks"),
            email: value("email"),
          });
          if (!result.ok) {
            setFailure({ error: result.error, fieldErrors: result.fieldErrors ?? {} });
            return;
          }
          setFailure(null);
          setSent({ edited: result.data.edited });
        });
      }}
    >
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}
      {existing ? <Alert>You sent this month’s update from this browser. Change anything and save it again.</Alert> : null}
      <div className={s.grid2}>
        {periodField}
        <SelectField
          label="Currency"
          name="currency"
          defaultValue={existing?.currency ?? defaultCurrency}
          options={CURRENCIES.map((c) => ({ value: c, label: c }))}
          error={errors.currency}
        />
      </div>

      <fieldset className={s.fieldset}>
        <legend>Numbers for {month}</legend>
        <div className={s.grid2}>
          <TextField
            label="MRR"
            name="mrr"
            inputMode="decimal"
            defaultValue={text(existing?.mrr)}
            placeholder="42,500"
            hint="Monthly recurring revenue"
            error={errors.mrr}
          />
          <TextField
            label="Net burn"
            name="burn"
            inputMode="decimal"
            value={burn}
            onChange={(e) => setBurn(e.currentTarget.value)}
            placeholder="80k"
            hint="Cash out minus cash in for the month; 0 if you’re profitable"
            error={errors.burn}
          />
        </div>
        <div className={s.grid2}>
          <TextField
            label="Cash in the bank"
            name="cash"
            inputMode="decimal"
            value={cash}
            onChange={(e) => setCash(e.currentTarget.value)}
            placeholder="1.2m"
            hint="At the end of the month"
            error={errors.cash}
          />
          <TextField
            label="Runway in months"
            name="runwayMonths"
            inputMode="decimal"
            defaultValue={text(existing?.runwayMonths)}
            placeholder={computed != null ? String(computed) : "Cash ÷ net burn"}
            hint={
              computed != null
                ? `Leave empty to use cash ÷ net burn: ${runwayLabel(computed)}.`
                : "Leave empty to work it out from cash and net burn."
            }
            error={errors.runwayMonths}
          />
        </div>
        <TextField
          label="Headcount"
          name="headcount"
          inputMode="numeric"
          defaultValue={text(existing?.headcount)}
          placeholder="14"
          hint="Full-time people"
          error={errors.headcount}
        />
      </fieldset>

      <fieldset className={s.fieldset}>
        <legend>In your words</legend>
        <TextAreaField
          label="Highlights"
          name="highlights"
          maxLength={HIGHLIGHTS_MAX}
          defaultValue={existing?.highlights ?? ""}
          placeholder="Wins, launches, hires, lessons"
          error={errors.highlights}
        />
        <TextAreaField
          label="Asks"
          name="asks"
          maxLength={ASKS_MAX}
          defaultValue={existing?.asks ?? ""}
          placeholder="Intros, hires, advice you need from us"
          error={errors.asks}
        />
      </fieldset>

      <TextField
        label="Your email"
        name="email"
        type="email"
        autoComplete="email"
        spellCheck={false}
        required
        maxLength={254}
        defaultValue={existing?.submittedByEmail ?? ""}
        placeholder="name@company.com"
        error={errors.email}
      />
      <div className={s.actions}>
        <p>Every figure is optional. {investor} sees what you send, and when.</p>
        <Button type="submit" disabled={pending || switching} aria-busy={pending}>
          {pending ? "Sending…" : existing ? "Save update" : `Send ${month} update`}
        </Button>
      </div>
    </form>
  );
}
