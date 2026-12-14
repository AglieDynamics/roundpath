"use client";

import { useState, useTransition, type FormEvent } from "react";
import { assignGateAction } from "@/app/review/orders/[id]/actions";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { SelectField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import type { GateId } from "@/lib/taxonomy";
import r from "./review.module.css";

type Option = { userId: string; name: string };

/** Lead control: give a gate to a named reviewer who may hold it, or hand it to someone else. */
export function AssignGate({
  orderId,
  gate,
  gateTitle,
  roleLabel,
  options,
  currentId,
}: {
  orderId: string;
  gate: GateId;
  gateTitle: string;
  roleLabel: string;
  options: readonly Option[];
  currentId: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const close = () => {
    setOpen(false);
    setError(null);
  };

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const userId = String(new FormData(e.currentTarget).get("assignee") ?? "");
    start(async () => {
      const result = await assignGateAction(orderId, { gate, userId });
      if (result.ok) close();
      else setError(result.error);
    });
  };

  return (
    <>
      <Button variant="secondary" size="small" onClick={() => setOpen(true)}>
        {currentId ? "Change reviewer" : "Assign"}
        <span className="visually-hidden"> for {gateTitle}</span>
      </Button>
      <Dialog open={open} onClose={close} title={`Assign ${gateTitle}`}>
        {options.length === 0 ? (
          <div className={r.formStack}>
            <Alert tone="warn" title={`Nobody on the roster can take ${gate}`}>
              It needs an active {roleLabel.toLowerCase()} who holds no other gate on this order (G5 and G6 may share a
              partner). Add one to the roster, or move someone off their other gate here first.
            </Alert>
            <div className={r.dialogActions}>
              <Button variant="secondary" onClick={close}>
                Close
              </Button>
              <ButtonLink href="/review/roster">Open the roster</ButtonLink>
            </div>
          </div>
        ) : (
          <form className={r.formStack} onSubmit={submit}>
            {error ? <Alert tone="error">{error}</Alert> : null}
            <SelectField
              label={`${roleLabel} for this gate`}
              name="assignee"
              defaultValue={options.find((o) => o.userId === currentId)?.userId ?? options[0]?.userId}
              options={options.map((o) => ({ value: o.userId, label: o.name }))}
              hint="Only people who hold no other gate on this order are listed; G5 and G6 may share a partner."
            />
            <div className={r.dialogActions}>
              <Button variant="secondary" onClick={close}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending} aria-busy={pending}>
                {pending ? "Assigning…" : "Assign"}
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </>
  );
}
