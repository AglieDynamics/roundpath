"use client";

import { useActionState, useState } from "react";
import { requestAccess, type RequestAccessState } from "@/app/actions/request-access";
import { CheckIcon } from "./icons";
import s from "./landing.module.css";

type Side = "founder" | "investor";

const INTERESTS: Record<Side, { value: string; label: string }[]> = {
  founder: [
    { value: "founder_pro", label: "Founder Pro: Raise CRM" },
    { value: "premium_review", label: "A Premium evaluation" },
  ],
  investor: [
    { value: "investor_pro", label: "Investor Pro: Portfolio" },
    { value: "investor_fund", label: "Investor Fund: demo for my team" },
  ],
};

const initial: RequestAccessState = { status: "idle" };

export function AccessForm() {
  const [state, action, pending] = useActionState(requestAccess, initial);
  const [side, setSide] = useState<Side>("founder");

  if (state.status === "success") {
    return (
      <div className={s.form} role="status">
        <div className={s.done}>
          <span className={s.doneIcon}>
            <CheckIcon size={22} />
          </span>
          <h3>Thanks, we’ll be in touch</h3>
          <p>
            We’ll write to <b>{state.email}</b> within one business day to set up a time. You can also create a free
            account and start a 14-day trial right away.
          </p>
        </div>
      </div>
    );
  }

  const errors = state.status === "error" ? state.fieldErrors : {};
  const values = state.status === "error" ? state.values : {};
  const fieldProps = (name: keyof typeof errors) => ({
    name,
    id: `ea-${name}`,
    defaultValue: values[name],
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? `ea-${name}-err` : undefined,
  });
  const fieldError = (name: keyof typeof errors) =>
    errors[name] ? (
      <span id={`ea-${name}-err`} className={s.err}>
        {errors[name]}
      </span>
    ) : null;

  return (
    <form action={action} className={s.form} noValidate>
      {state.status === "error" ? (
        <p className={s.formAlert} role="alert">
          {state.message}
        </p>
      ) : null}

      <fieldset className={s.sideSwitch}>
        <legend>I am</legend>
        {(["founder", "investor"] as const).map((v) => (
          <label key={v}>
            <input type="radio" name="side" value={v} checked={side === v} onChange={() => setSide(v)} />
            {v === "founder" ? "A founder raising" : "An investor"}
          </label>
        ))}
      </fieldset>

      <div className={s.fields}>
        <label className={s.field} htmlFor="ea-name">
          Your name
          <input {...fieldProps("name")} type="text" autoComplete="name" required maxLength={120} />
          {fieldError("name")}
        </label>
        <label className={s.field} htmlFor="ea-email">
          Work email
          <input {...fieldProps("email")} type="email" autoComplete="email" inputMode="email" required maxLength={200} />
          {fieldError("email")}
        </label>
        <label className={s.field} htmlFor="ea-company">
          {side === "founder" ? "Company" : "Fund or firm"}
          <input {...fieldProps("company")} type="text" autoComplete="organization" required maxLength={160} />
          {fieldError("company")}
        </label>
        <label className={s.field} htmlFor="ea-interest">
          I want to try
          <select
            {...fieldProps("interest")}
            key={side}
            defaultValue={values.side === side && values.interest ? values.interest : INTERESTS[side][0]?.value}
          >
            {INTERESTS[side].map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          {fieldError("interest")}
        </label>
        <label className={s.fieldWide} htmlFor="ea-message">
          <span>
            Anything we should know? <span className={s.small}>Optional</span>
          </span>
          <textarea
            {...fieldProps("message")}
            maxLength={1000}
            placeholder={side === "founder" ? "Stage, round size, when you plan to raise" : "Team size, fund size, the tools you use today"}
          />
          {fieldError("message")}
        </label>
      </div>

      <div className={s.formFoot}>
        <button type="submit" className={s.btn} disabled={pending}>
          {pending ? "Sending…" : "Send request"}
        </button>
        <p>We use your details only to contact you about RoundPath. No newsletter.</p>
      </div>
    </form>
  );
}
