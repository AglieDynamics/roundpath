"use client";

import { useState, useTransition, type ComponentProps } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import type { ActionResult } from "@/lib/action-result";
import s from "./data-room.module.css";

type Failure = Extract<ActionResult, { ok: false }>;

/**
 * A button that opens a one-field dialog: creating a folder, renaming a folder or a file.
 * `field` is the key the action reports field errors under.
 */
export function NameDialogButton({
  trigger,
  title,
  label,
  field,
  defaultValue = "",
  maxLength,
  hint,
  submitLabel,
  pendingLabel,
  onSubmit,
}: {
  trigger: Omit<ComponentProps<typeof Button>, "onClick" | "children"> & { text: string };
  title: string;
  label: string;
  field: string;
  defaultValue?: string;
  maxLength: number;
  hint?: string;
  submitLabel: string;
  pendingLabel: string;
  onSubmit: (value: string) => Promise<ActionResult>;
}) {
  const [open, setOpen] = useState(false);
  const { text, ...buttonProps } = trigger;
  return (
    <>
      <Button {...buttonProps} onClick={() => setOpen(true)}>
        {text}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={title}>
        <NameForm
          label={label}
          field={field}
          defaultValue={defaultValue}
          maxLength={maxLength}
          hint={hint}
          submitLabel={submitLabel}
          pendingLabel={pendingLabel}
          onSubmit={onSubmit}
          onDone={() => setOpen(false)}
        />
      </Dialog>
    </>
  );
}

function NameForm({
  label,
  field,
  defaultValue,
  maxLength,
  hint,
  submitLabel,
  pendingLabel,
  onSubmit,
  onDone,
}: {
  label: string;
  field: string;
  defaultValue: string;
  maxLength: number;
  hint?: string;
  submitLabel: string;
  pendingLabel: string;
  onSubmit: (value: string) => Promise<ActionResult>;
  onDone: () => void;
}) {
  const [failure, setFailure] = useState<Failure | null>(null);
  const [pending, start] = useTransition();
  const fieldError = failure?.fieldErrors?.[field];

  return (
    <form
      className={s.form}
      onSubmit={(e) => {
        e.preventDefault();
        const value = String(new FormData(e.currentTarget).get(field) ?? "");
        start(async () => {
          const result = await onSubmit(value);
          if (!result.ok) {
            setFailure(result);
            return;
          }
          onDone();
        });
      }}
    >
      {failure && !fieldError ? <Alert tone="error">{failure.error}</Alert> : null}
      <TextField
        label={label}
        name={field}
        defaultValue={defaultValue}
        maxLength={maxLength}
        required
        autoComplete="off"
        hint={hint}
        error={fieldError}
      />
      <div className={s.formActions}>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? pendingLabel : submitLabel}
        </Button>
      </div>
    </form>
  );
}
