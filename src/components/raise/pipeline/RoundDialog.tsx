"use client";

import { useState, useTransition } from "react";
import { saveRoundAction } from "@/app/(app)/w/[slug]/raise/actions";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { SelectField, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import type { ActionResult } from "@/lib/action-result";
import { CURRENCIES } from "@/lib/taxonomy";
import s from "./pipeline.module.css";

export type RoundFields = { name: string; currency: string; targetAmount: number | null; targetClose: string | null };

function RoundForm({ slug, round, onSaved }: { slug: string; round: RoundFields | null; onSaved: () => void }) {
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();
  const errors = result && !result.ok ? (result.fieldErrors ?? {}) : {};

  return (
    <form
      className={s.formStack}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        start(async () => {
          const r = await saveRoundAction(slug, data);
          setResult(r);
          if (r.ok) onSaved();
        });
      }}
    >
      {result && !result.ok ? <Alert tone="error">{result.error}</Alert> : null}
      <TextField label="Round name" name="name" defaultValue={round?.name ?? ""} required maxLength={80} placeholder="Seed round" error={errors.name} />
      <div className={s.formGrid}>
        <TextField
          label="Target"
          name="targetAmount"
          inputMode="decimal"
          autoComplete="off"
          placeholder="1,500,000"
          defaultValue={round?.targetAmount ?? ""}
          hint="Amounts like 1.5m or 750k work too."
          error={errors.targetAmount}
        />
        <SelectField
          label="Currency"
          name="currency"
          defaultValue={round?.currency ?? "EUR"}
          options={CURRENCIES.map((c) => ({ value: c, label: c }))}
          error={errors.currency}
        />
        <TextField
          className={s.wide}
          label="Target close date"
          name="targetClose"
          type="date"
          defaultValue={round?.targetClose ?? ""}
          error={errors.targetClose}
        />
      </div>
      <div className={s.formActions}>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : round ? "Save round" : "Start round"}
        </Button>
      </div>
    </form>
  );
}

/** Edits the round's name, target, currency and close date, or starts a round when none is open. */
export function RoundDialog({ slug, round, disabled = false }: { slug: string; round: RoundFields | null; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const title = round ? "Edit round" : "Set up your round";
  return (
    <>
      <Button variant={round ? "secondary" : "primary"} disabled={disabled} onClick={() => setOpen(true)}>
        {title}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={title}>
        <RoundForm slug={slug} round={round} onSaved={() => setOpen(false)} />
      </Dialog>
    </>
  );
}
