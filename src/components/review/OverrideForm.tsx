"use client";

import { useState, useTransition, type FormEvent } from "react";
import { addOverrideAction } from "@/app/review/orders/[id]/actions";
import { Button } from "@/components/ui/Button";
import { SelectField, TextAreaField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import ui from "@/components/ui/ui.module.css";
import type { ActionResult } from "@/lib/action-result";
import { OVERRIDE_REASON_MIN_LENGTH } from "@/lib/review/rules";
import type { GateId } from "@/lib/taxonomy";
import r from "./review.module.css";

export type OverrideDimension = { id: string; name: string; subScores: { id: string; name: string; countedScore: number }[] };

const SCORES = [0, 1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: `${n}/5` }));

/** Changes one sub-score of the draft. The reason is shown on the released report. */
export function OverrideForm({ orderId, gate, dimensions }: { orderId: string; gate: GateId; dimensions: readonly OverrideDimension[] }) {
  const [result, setResult] = useState<ActionResult | null>(null);
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();
  const errors = result && !result.ok ? (result.fieldErrors ?? {}) : {};
  const length = reason.trim().length;

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const [dimension = "", subScore = ""] = String(data.get("criterion") ?? "").split("|");
    start(async () => {
      const next = await addOverrideAction(orderId, { gate, dimension, subScore, toScore: Number(data.get("toScore")), reason });
      setResult(next);
      if (next.ok) {
        form.reset();
        setReason("");
      }
    });
  };

  return (
    <form className={r.formStack} onSubmit={submit}>
      {result && !result.ok ? <Alert tone="error">{result.error}</Alert> : null}
      {result?.ok ? <Alert tone="ok">Score changed. The draft below and the grade use it now.</Alert> : null}
      <div className={r.formGrid}>
        <label className={ui.field}>
          Sub-score
          <select name="criterion" className={ui.control} required defaultValue="" aria-invalid={errors.subScore ? true : undefined}>
            <option value="" disabled>
              Pick a sub-score
            </option>
            {dimensions.map((d) => (
              <optgroup key={d.id} label={`${d.id} ${d.name}`}>
                {d.subScores.map((s) => (
                  <option key={s.id} value={`${d.id}|${s.id}`}>
                    {s.id} {s.name}, now {s.countedScore}/5
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <SelectField label="New score" name="toScore" options={SCORES} defaultValue="3" error={errors.toScore} />
      </div>
      <TextAreaField
        label="Reason"
        name="overrideReason"
        rows={3}
        maxLength={4_000}
        value={reason}
        onChange={(e) => setReason(e.currentTarget.value)}
        error={errors.reason}
        hint="Shown on the released report next to the change."
      />
      <div className={r.fieldFoot}>
        <span className={`num ${length < OVERRIDE_REASON_MIN_LENGTH ? r.short : ""}`}>
          {length < OVERRIDE_REASON_MIN_LENGTH ? `${OVERRIDE_REASON_MIN_LENGTH - length} more characters needed` : `${length} characters`}
        </span>
        <Button type="submit" variant="secondary" disabled={pending} aria-busy={pending}>
          {pending ? "Changing…" : "Change score"}
        </Button>
      </div>
    </form>
  );
}
