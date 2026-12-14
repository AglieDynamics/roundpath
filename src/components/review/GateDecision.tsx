"use client";

import { useState, useTransition, type FormEvent } from "react";
import { sendBackAction, signGateAction } from "@/app/review/orders/[id]/actions";
import { Button } from "@/components/ui/Button";
import { SelectField, TextAreaField } from "@/components/ui/Field";
import { Dialog } from "@/components/ui/Dialog";
import { Alert } from "@/components/ui/States";
import type { ActionResult } from "@/lib/action-result";
import { SEND_BACK_REASON_MIN_LENGTH } from "@/lib/review/console";
import type { GateId } from "@/lib/taxonomy";
import r from "./review.module.css";

type Gate = { id: GateId; label: string };

/** Sign the open gate (with a confirmation that says what happens next) or send it back. */
export function GateDecision({
  orderId,
  gate,
  next,
  blocker,
  targets,
  customer,
}: {
  orderId: string;
  gate: Gate;
  /** The gate that opens after this one; null at G6, where signing releases the report. */
  next: Gate | null;
  /** Why the gate can't be signed yet, or null when it can. */
  blocker: string | null;
  /** Gates this one can be sent back to: itself and every earlier gate. */
  targets: readonly Gate[];
  /** Who receives the report and reads send-back reasons. */
  customer: "founder" | "investor";
}) {
  const [dialog, setDialog] = useState<"sign" | "send_back" | null>(null);
  const close = () => setDialog(null);
  return (
    <div className={r.decision}>
      <Button onClick={() => setDialog("sign")} disabled={blocker !== null} aria-describedby="sign-blocker">
        {next ? `Sign ${gate.id}` : "Sign and release"}
      </Button>
      <Button variant="secondary" onClick={() => setDialog("send_back")}>
        Send back
      </Button>
      <span id="sign-blocker" className={r.blocker}>
        {blocker ?? (next ? `Ready to sign. ${next.label} opens next.` : `Ready to sign. Signing releases the report to the ${customer}.`)}
      </span>
      <Dialog open={dialog === "sign"} onClose={close} title={next ? `Sign ${gate.label}` : "Sign G6 and release"}>
        <SignConfirm orderId={orderId} gate={gate} next={next} customer={customer} onDone={close} />
      </Dialog>
      <Dialog open={dialog === "send_back"} onClose={close} title={`Send ${gate.id} back`}>
        <SendBackForm orderId={orderId} from={gate} targets={targets} customer={customer} onDone={close} />
      </Dialog>
    </div>
  );
}

function SignConfirm({
  orderId,
  gate,
  next,
  customer,
  onDone,
}: {
  orderId: string;
  gate: Gate;
  next: Gate | null;
  customer: "founder" | "investor";
  onDone: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className={r.formStack}>
      <p>
        {next
          ? `Your name and the time are recorded against ${gate.label}, and ${next.label} opens with its own due date.`
          : `Your name and the time are recorded against G6, the report is released to the ${customer} now and the release can’t be undone.`}
      </p>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className={r.dialogActions}>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button
          disabled={pending}
          aria-busy={pending}
          onClick={() =>
            start(async () => {
              const result = await signGateAction(orderId, gate.id);
              if (result.ok) onDone();
              else setError(result.error);
            })
          }
        >
          {pending ? "Signing…" : next ? `Sign ${gate.id}` : "Sign and release"}
        </Button>
      </div>
    </div>
  );
}

function SendBackForm({
  orderId,
  from,
  targets,
  customer,
  onDone,
}: {
  orderId: string;
  from: Gate;
  targets: readonly Gate[];
  customer: "founder" | "investor";
  onDone: () => void;
}) {
  const [result, setResult] = useState<ActionResult | null>(null);
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();
  const errors = result && !result.ok ? (result.fieldErrors ?? {}) : {};
  const length = reason.trim().length;

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const picked = String(new FormData(e.currentTarget).get("sendBackTo") ?? "");
    const to = targets.find((t) => t.id === picked)?.id ?? from.id;
    start(async () => {
      const next = await sendBackAction(orderId, { from: from.id, to, reason });
      setResult(next);
      if (next.ok) onDone();
    });
  };

  return (
    <form className={r.formStack} onSubmit={submit}>
      <p className={r.muted}>
        The gate you pick reopens for its reviewer with a new due date. Gates after it lose their signatures and checks. The{" "}
        {customer} sees the reason in the order thread.
      </p>
      {result && !result.ok ? <Alert tone="error">{result.error}</Alert> : null}
      <SelectField
        label="Send back to"
        name="sendBackTo"
        defaultValue={targets.at(-1)?.id}
        options={targets.map((t) => ({ value: t.id, label: t.id === from.id ? `${t.label} (redo this gate)` : t.label }))}
        error={errors.to}
      />
      <TextAreaField
        label="Why"
        name="sendBackReason"
        rows={4}
        maxLength={4_000}
        value={reason}
        onChange={(e) => setReason(e.currentTarget.value)}
        error={errors.reason}
        hint={`Plain words: the ${customer} reads this.`}
      />
      <div className={r.fieldFoot}>
        <span className={`num ${length < SEND_BACK_REASON_MIN_LENGTH ? r.short : ""}`}>
          {length < SEND_BACK_REASON_MIN_LENGTH ? `${SEND_BACK_REASON_MIN_LENGTH - length} more characters needed` : `${length} characters`}
        </span>
      </div>
      <div className={r.dialogActions}>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="danger" disabled={pending} aria-busy={pending}>
          {pending ? "Sending back…" : "Send back"}
        </Button>
      </div>
    </form>
  );
}
