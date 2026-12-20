"use client";

import { useState, useTransition } from "react";
import { updateDealAction } from "@/app/(app)/w/[slug]/portfolio/deals/[id]/actions";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import type { ActionResult } from "@/lib/action-result";
import { PASS_REASON_MAX } from "@/lib/portfolio/deals-rules";
import type { DealStage } from "@/lib/taxonomy";
import { DealFields, type DealFieldValues, type MemberOption } from "./DealFields";
import s from "./deals.module.css";

/** Company facts, owner, next step, notes, and the pass reason while the deal is Passed. */
export function DealDetailsForm({
  slug,
  dealId,
  stage,
  values,
  passReason,
  members,
  countries,
  canEdit,
}: {
  slug: string;
  dealId: string;
  stage: DealStage;
  values: DealFieldValues;
  passReason: string | null;
  members: readonly MemberOption[];
  countries: readonly string[];
  canEdit: boolean;
}) {
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();
  const errors = result && !result.ok ? (result.fieldErrors ?? {}) : {};

  return (
    <form
      className={s.stack}
      aria-label="Deal details"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        start(async () => setResult(await updateDealAction(slug, dealId, data)));
      }}
    >
      {result && !result.ok ? <Alert tone="error">{result.error}</Alert> : null}
      <fieldset className={s.formGrid} disabled={!canEdit}>
        <legend className="visually-hidden">Company, owner and next step</legend>
        <DealFields idPrefix="deal" values={values} members={members} countries={countries} errors={errors} />
        {stage === "passed" ? (
          <TextField
            id="deal-passReason"
            className={s.wide}
            label="Why you passed"
            name="passReason"
            maxLength={PASS_REASON_MAX}
            defaultValue={passReason ?? ""}
            hint="Kept for your team’s learning. The founder doesn’t see it."
            error={errors.passReason}
          />
        ) : (
          <input type="hidden" name="passReason" value={passReason ?? ""} />
        )}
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
