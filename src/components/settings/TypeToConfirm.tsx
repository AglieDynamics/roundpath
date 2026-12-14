"use client";

import { useState, useTransition, type FormEvent, type HTMLAttributes, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import type { ActionResult, FieldErrors } from "@/lib/action-result";
import s from "./settings.module.css";

/**
 * The confirmation step of a deletion: what will be lost, then a field where the person
 * types `expected`, then any `extraFields` (a password, say). The delete button stays off
 * until the text matches and the extra fields are `extraReady`.
 */
export function TypeToConfirm({
  consequence,
  field,
  expected,
  matches,
  inputMode,
  submitLabel,
  pendingLabel,
  onConfirm,
  onCancel,
  extraFields,
  extraReady = true,
}: {
  consequence: ReactNode;
  /** Field name, matching the action's field errors. */
  field: string;
  expected: string;
  matches: (typed: string) => boolean;
  inputMode?: HTMLAttributes<HTMLInputElement>["inputMode"];
  submitLabel: string;
  pendingLabel: string;
  onConfirm: (typed: string) => Promise<ActionResult>;
  onCancel: () => void;
  /** More fields below the typed confirmation, given the action's field errors. */
  extraFields?: (fieldErrors: FieldErrors | undefined) => ReactNode;
  /** Whether the extra fields are filled in. */
  extraReady?: boolean;
}) {
  const [typed, setTyped] = useState("");
  const [result, setResult] = useState<Extract<ActionResult, { ok: false }> | null>(null);
  const [pending, start] = useTransition();
  const ready = matches(typed) && extraReady;

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!ready) return;
    start(async () => {
      const outcome = await onConfirm(typed);
      setResult(outcome.ok ? null : outcome);
    });
  };

  return (
    <form className={s.formStack} onSubmit={submit}>
      {consequence}
      {result ? <Alert tone="error">{result.error}</Alert> : null}
      <TextField
        label={
          <span>
            Type <span className={s.confirmValue}>{expected}</span> to confirm
          </span>
        }
        name={field}
        value={typed}
        onChange={(e) => setTyped(e.currentTarget.value)}
        inputMode={inputMode}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        required
        error={result?.fieldErrors?.[field]}
      />
      {extraFields?.(result?.fieldErrors)}
      <div className={s.dialogActions}>
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="danger" disabled={!ready || pending} aria-busy={pending}>
          {pending ? pendingLabel : submitLabel}
        </Button>
      </div>
    </form>
  );
}
