"use client";

import { useState, useTransition } from "react";
import { updateInvestorAction } from "@/app/(app)/w/[slug]/raise/investors/[id]/actions";
import { Button } from "@/components/ui/Button";
import { TextAreaField, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import type { ActionResult } from "@/lib/action-result";
import type { RaiseStage } from "@/lib/taxonomy";
import s from "./investor.module.css";

export type InvestorDetails = {
  stage: RaiseStage;
  contactName: string | null;
  contactEmail: string | null;
  warmIntroPath: string | null;
  amountTargeted: number | null;
  amountCommitted: number | null;
  nextStep: string | null;
  dueDate: string | null;
  passReason: string | null;
  notes: string | null;
};

/** Contact, warm intro path, amounts, next step, pass reason (when Passed) and notes. */
export function InvestorDetailsForm({
  slug,
  investorId,
  details,
  canEdit,
}: {
  slug: string;
  investorId: string;
  details: InvestorDetails;
  canEdit: boolean;
}) {
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();
  const errors = result && !result.ok ? (result.fieldErrors ?? {}) : {};
  const readOnly = !canEdit;

  return (
    <form
      className={s.formStack}
      aria-label="Investor details"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        start(async () => setResult(await updateInvestorAction(slug, investorId, data)));
      }}
    >
      {result && !result.ok ? <Alert tone="error">{result.error}</Alert> : null}
      <fieldset className={s.formGrid} disabled={readOnly}>
        <legend className="visually-hidden">Contact, amounts and next step</legend>
        <TextField label="Contact name" name="contactName" autoComplete="off" maxLength={120} defaultValue={details.contactName ?? ""} error={errors.contactName} />
        <TextField label="Contact email" name="contactEmail" type="email" autoComplete="off" defaultValue={details.contactEmail ?? ""} error={errors.contactEmail} />
        <TextField
          className={s.wide}
          label="Warm intro path"
          name="warmIntroPath"
          maxLength={300}
          placeholder="Who can introduce you, and how they know the investor"
          defaultValue={details.warmIntroPath ?? ""}
          error={errors.warmIntroPath}
        />
        <TextField
          label="Amount targeted"
          name="amountTargeted"
          inputMode="decimal"
          autoComplete="off"
          placeholder="250k"
          defaultValue={details.amountTargeted ?? ""}
          error={errors.amountTargeted}
        />
        <TextField
          label="Amount committed"
          name="amountCommitted"
          inputMode="decimal"
          autoComplete="off"
          placeholder="250k"
          defaultValue={details.amountCommitted ?? ""}
          hint="Counts toward the round once the investor is in Committed."
          error={errors.amountCommitted}
        />
        <TextField label="Next step" name="nextStep" maxLength={200} placeholder="Send the data room" defaultValue={details.nextStep ?? ""} error={errors.nextStep} />
        <TextField label="Next step due" name="dueDate" type="date" defaultValue={details.dueDate ?? ""} error={errors.dueDate} />
        {details.stage === "passed" ? (
          <TextField
            className={s.wide}
            label="Why they passed"
            name="passReason"
            maxLength={300}
            placeholder="Too early, outside thesis, conflict…"
            defaultValue={details.passReason ?? ""}
            error={errors.passReason}
          />
        ) : (
          <input type="hidden" name="passReason" value={details.passReason ?? ""} />
        )}
        <TextAreaField className={s.wide} label="Notes" name="notes" maxLength={5000} rows={5} defaultValue={details.notes ?? ""} error={errors.notes} />
      </fieldset>
      {canEdit ? (
        <div className={s.formFoot}>
          {result?.ok && !pending ? (
            <span className={s.saved} role="status">
              Saved
            </span>
          ) : null}
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save details"}
          </Button>
        </div>
      ) : null}
    </form>
  );
}
