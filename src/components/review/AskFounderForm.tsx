"use client";

import { useState, useTransition, type FormEvent } from "react";
import { askFounderAction } from "@/app/review/orders/[id]/actions";
import { Button } from "@/components/ui/Button";
import { TextAreaField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import type { ActionResult } from "@/lib/action-result";
import type { GateId } from "@/lib/taxonomy";
import r from "./review.module.css";

/**
 * Asks the customer (the founder, or the investor whose application is reviewed) a question
 * from the open gate. The delivery clock pauses until they answer.
 */
export function AskFounderForm({ orderId, gate, customer }: { orderId: string; gate: GateId; customer: "founder" | "investor" }) {
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();
  const errors = result && !result.ok ? (result.fieldErrors ?? {}) : {};

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const question = String(new FormData(form).get("founderQuestion") ?? "");
    start(async () => {
      const next = await askFounderAction(orderId, { gate, question });
      setResult(next);
      if (next.ok) form.reset();
    });
  };

  return (
    <form className={r.formStack} onSubmit={submit}>
      {result && !result.ok ? <Alert tone="error">{result.error}</Alert> : null}
      {result?.ok ? (
        <Alert tone="ok">
          {customer === "investor"
            ? "Question sent. The investor’s workspace owners have an email with a link to answer it."
            : "Question sent. The founder has an email with a link to answer it."}
        </Alert>
      ) : null}
      <TextAreaField
        label={`Ask the ${customer}`}
        name="founderQuestion"
        rows={3}
        maxLength={4_000}
        required
        error={errors.question}
        hint={`Asked from ${gate}. The delivery clock pauses until they answer, and you can’t sign until they do.`}
      />
      <div>
        <Button type="submit" variant="secondary" disabled={pending} aria-busy={pending}>
          {pending ? "Sending…" : "Send question"}
        </Button>
      </div>
    </form>
  );
}
