"use client";

import { useState, useTransition, type FormEvent } from "react";
import { assignSecondReaderAction, markDiscussedAction, recordSecondReadAction } from "@/app/review/quality/actions";
import { Button } from "@/components/ui/Button";
import { SelectField, TextAreaField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import type { ActionResult } from "@/lib/action-result";
import { GRADES } from "@/lib/review/console";
import r from "./review.module.css";

/** Lead control: pick the second partner for a sampled report. */
export function AssignSecondReader({ orderId, partners, currentId }: { orderId: string; partners: readonly { userId: string; name: string }[]; currentId: string | null }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (partners.length === 0) {
    return <p className={r.small}>No eligible partner: the second reader must be an active partner who signed neither G5 nor G6 here.</p>;
  }
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const userId = String(new FormData(e.currentTarget).get(`second-${orderId}`) ?? "");
    start(async () => {
      const result = await assignSecondReaderAction(orderId, userId);
      setError(result.ok ? null : result.error);
    });
  };
  return (
    <form className={r.inlineForm} onSubmit={submit}>
      <SelectField
        label="Second partner"
        name={`second-${orderId}`}
        defaultValue={currentId ?? partners[0]?.userId}
        options={partners.map((p) => ({ value: p.userId, label: p.name }))}
      />
      <Button type="submit" variant="secondary" disabled={pending} aria-busy={pending}>
        {pending ? "Assigning…" : currentId ? "Reassign" : "Assign"}
      </Button>
      {error ? (
        <span className={r.actionError} role="alert">
          {error}
        </span>
      ) : null}
    </form>
  );
}

/** The second partner's read: their own grade and what they saw. */
export function SecondReadForm({ orderId }: { orderId: string }) {
  const [result, setResult] = useState<ActionResult<{ disagreement: boolean }> | null>(null);
  const [pending, start] = useTransition();
  const errors = result && !result.ok ? (result.fieldErrors ?? {}) : {};
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const grade = GRADES.find((g) => g === data.get("secondGrade"));
    if (!grade) {
      setResult({ ok: false, error: "Pick your grade.", fieldErrors: { grade: "Pick your grade." } });
      return;
    }
    start(async () => setResult(await recordSecondReadAction(orderId, { grade, notes: String(data.get("secondNotes") ?? "") })));
  };
  return (
    <form className={r.formStack} onSubmit={submit}>
      {result && !result.ok ? <Alert tone="error">{result.error}</Alert> : null}
      <SelectField
        label="Your grade"
        name="secondGrade"
        defaultValue=""
        options={[{ value: "", label: "Pick a grade" }, ...GRADES.map((g) => ({ value: g, label: g }))]}
        error={errors.grade}
        hint="Read the report and the material first, without looking at the released grade."
      />
      <TextAreaField label="Notes" name="secondNotes" rows={4} maxLength={4_000} required error={errors.notes} hint="What you saw differently, or that you agree and why." />
      <div>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Recording…" : "Record second read"}
        </Button>
      </div>
    </form>
  );
}

/** Lead control: the disagreement was discussed at the weekly review. */
export function MarkDiscussedButton({ orderId }: { orderId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <span className={r.inlineForm}>
      <Button
        variant="secondary"
        size="small"
        disabled={pending}
        aria-busy={pending}
        onClick={() =>
          start(async () => {
            const result = await markDiscussedAction(orderId);
            setError(result.ok ? null : result.error);
          })
        }
      >
        {pending ? "Saving…" : "Mark discussed"}
      </Button>
      {error ? (
        <span className={r.actionError} role="alert">
          {error}
        </span>
      ) : null}
    </span>
  );
}
