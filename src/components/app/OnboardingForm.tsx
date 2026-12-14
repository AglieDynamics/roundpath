"use client";

import { useState, useTransition } from "react";
import { createWorkspaceAction, type OnboardingState } from "@/app/onboarding/actions";
import { Button } from "@/components/ui/Button";
import { SelectField, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import { COMPANY_STAGE_LABEL, COMPANY_STAGES, CURRENCIES } from "@/lib/taxonomy";
import s from "./app.module.css";

type Kind = "founder" | "investor";

export function OnboardingForm() {
  const [kind, setKind] = useState<Kind>("founder");
  const [state, setState] = useState<OnboardingState>(null);
  const [pending, start] = useTransition();
  const errors = state && !state.ok ? (state.fieldErrors ?? {}) : {};

  return (
    <form
      className={s.formStack}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        start(async () => setState(await createWorkspaceAction(null, data)));
      }}
    >
      {state && !state.ok ? <Alert tone="error">{state.error}</Alert> : null}

      <fieldset className={s.kinds}>
        <legend>What are you setting up?</legend>
        <label className={s.kindCard}>
          <b>
            <input type="radio" name="kind" value="founder" checked={kind === "founder"} onChange={() => setKind("founder")} />
            A company raising
          </b>
          <span>Raise CRM: your investor pipeline, decks, submissions and evaluations.</span>
        </label>
        <label className={s.kindCard}>
          <b>
            <input type="radio" name="kind" value="investor" checked={kind === "investor"} onChange={() => setKind("investor")} />
            An investor or fund
          </b>
          <span>Portfolio: deal flow, diligence, positions and LP reporting.</span>
        </label>
      </fieldset>

      <TextField
        key={kind}
        label={kind === "founder" ? "Company name" : "Fund or firm name"}
        name="name"
        autoComplete="organization"
        required
        maxLength={80}
        error={errors.name}
      />

      {kind === "founder" ? (
        <>
          <TextField
            label="Website"
            name="website"
            inputMode="url"
            autoComplete="url"
            placeholder="acme.com"
            hint="Optional. It fills in your listing for investors; you can change it later."
            error={errors.website}
          />
          <SelectField
            label="Stage"
            name="stage"
            defaultValue="seed"
            options={COMPANY_STAGES.map((v) => ({ value: v, label: COMPANY_STAGE_LABEL[v] }))}
            error={errors.stage}
          />
          <div className={s.grid2}>
            <TextField
              label="Round target"
              name="roundTarget"
              inputMode="decimal"
              placeholder="1,500,000"
              hint="Optional. You can change it later."
              error={errors.roundTarget}
            />
            <SelectField label="Currency" name="currency" defaultValue="EUR" options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
          </div>
        </>
      ) : null}

      <Button type="submit" disabled={pending}>
        {pending ? "Creating workspace…" : "Create workspace"}
      </Button>
    </form>
  );
}
