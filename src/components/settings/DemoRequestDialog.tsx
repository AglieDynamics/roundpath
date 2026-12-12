"use client";

import { useState, useTransition } from "react";
import { requestDemoAction } from "@/app/(app)/w/[slug]/settings/billing/actions";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { SelectField, TextAreaField, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import type { ActionResult } from "@/lib/action-result";
import { AUM_BAND_LABEL, AUM_BANDS } from "@/lib/billing/demo";
import s from "./settings.module.css";

type Prefill = { name: string; email: string; firm: string };

const AUM_OPTIONS = [
  { value: "", label: "Prefer not to say" },
  ...AUM_BANDS.map((band) => ({ value: band, label: AUM_BAND_LABEL[band] })),
];

function DemoForm({ slug, prefill, onDone }: { slug: string; prefill: Prefill; onDone: () => void }) {
  const [result, setResult] = useState<ActionResult<{ email: string }> | null>(null);
  const [pending, start] = useTransition();
  const errors = result && !result.ok ? (result.fieldErrors ?? {}) : {};

  if (result?.ok) {
    return (
      <div className={s.formStack}>
        <Alert tone="ok" title="Request sent">
          The RoundPath team will reply to {result.data.email} to find a time.
        </Alert>
        <div className={s.dialogActions}>
          <Button onClick={onDone}>Close</Button>
        </div>
      </div>
    );
  }

  return (
    <form
      className={s.formStack}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const field = (name: string) => String(data.get(name) ?? "");
        start(async () =>
          setResult(
            await requestDemoAction(slug, {
              name: field("demoName"),
              email: field("demoEmail"),
              firm: field("demoFirm"),
              aumBand: field("demoAum"),
              message: field("demoMessage"),
            }),
          ),
        );
      }}
    >
      <p className={s.muted}>
        Investor Fund is set up with you on a call: seats, vehicles and LP reporting for your team. Tell us where to
        reach you.
      </p>
      {result && !result.ok ? <Alert tone="error">{result.error}</Alert> : null}
      <div className={s.fieldRow}>
        <TextField label="Your name" name="demoName" defaultValue={prefill.name} autoComplete="name" required maxLength={120} error={errors.name} />
        <TextField
          label="Work email"
          name="demoEmail"
          type="email"
          defaultValue={prefill.email}
          autoComplete="email"
          spellCheck={false}
          required
          error={errors.email}
        />
      </div>
      <div className={s.fieldRow}>
        <TextField label="Fund or firm" name="demoFirm" defaultValue={prefill.firm} autoComplete="organization" required maxLength={120} error={errors.firm} />
        <SelectField label="Assets under management" name="demoAum" defaultValue="" options={AUM_OPTIONS} error={errors.aumBand} />
      </div>
      <TextAreaField
        label="Anything we should know?"
        name="demoMessage"
        maxLength={2000}
        hint="Optional. Team size, funds you run, tools you use today."
        error={errors.message}
      />
      <div className={s.dialogActions}>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Sending…" : "Request a demo"}
        </Button>
      </div>
    </form>
  );
}

export function DemoRequestDialog({ slug, prefill }: { slug: string; prefill: Prefill }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Book a demo
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Book an Investor Fund demo">
        <DemoForm slug={slug} prefill={prefill} onDone={() => setOpen(false)} />
      </Dialog>
    </>
  );
}
