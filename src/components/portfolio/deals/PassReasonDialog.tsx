"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { TextAreaField } from "@/components/ui/Field";
import { PASS_REASON_MAX, passReasonSchema } from "@/lib/portfolio/deals-rules";
import s from "./deals.module.css";

/**
 * Asks why the team passed before a deal moves to Passed. The reason stays on the deal for
 * your own learning; nothing is shared with the founder.
 */
export function PassReasonDialog({
  companyName,
  initialReason,
  onConfirm,
  onCancel,
}: {
  /** The deal being passed on; null keeps the dialog closed. */
  companyName: string | null;
  initialReason: string;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}) {
  return (
    <Dialog open={companyName !== null} onClose={onCancel} title={`Pass on ${companyName ?? "this deal"}`}>
      <PassReasonForm initialReason={initialReason} onConfirm={onConfirm} onCancel={onCancel} />
    </Dialog>
  );
}

function PassReasonForm({
  initialReason,
  onConfirm,
  onCancel,
}: {
  initialReason: string;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState(initialReason);
  const [error, setError] = useState<string | undefined>();

  return (
    <form
      className={s.stack}
      onSubmit={(e) => {
        e.preventDefault();
        const parsed = passReasonSchema.safeParse(reason);
        if (!parsed.success) {
          setError(parsed.error.issues[0]?.message);
          return;
        }
        onConfirm(parsed.data);
      }}
    >
      <p className={s.muted}>Your team sees this reason on the deal. The founder doesn’t.</p>
      <TextAreaField
        label="Why are you passing?"
        name="passReason"
        rows={3}
        maxLength={PASS_REASON_MAX}
        placeholder="Too early, outside thesis, valuation, conflict…"
        value={reason}
        onChange={(e) => {
          setReason(e.target.value);
          setError(undefined);
        }}
        error={error}
        autoFocus
      />
      <div className={s.formFoot}>
        <Button variant="secondary" onClick={onCancel}>
          Keep in pipeline
        </Button>
        <Button type="submit">Move to Passed</Button>
      </div>
    </form>
  );
}
