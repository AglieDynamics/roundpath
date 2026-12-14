"use client";

import { useState, useTransition, type FormEvent } from "react";
import { addReviewerAction, setReviewerActiveAction } from "@/app/review/roster/actions";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Checkbox, SelectField, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import type { ActionResult } from "@/lib/action-result";
import { STAFF_ROLE_LABEL } from "@/lib/taxonomy";
import r from "./review.module.css";

const ROLE_OPTIONS = (Object.keys(STAFF_ROLE_LABEL) as (keyof typeof STAFF_ROLE_LABEL)[]).map((role) => ({ value: role, label: STAFF_ROLE_LABEL[role] }));

/** Lead form: add an existing RoundPath user to the roster with a role. */
export function AddReviewerForm() {
  const [result, setResult] = useState<ActionResult<{ name: string }> | null>(null);
  const [pending, start] = useTransition();
  const errors = result && !result.ok ? (result.fieldErrors ?? {}) : {};

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const role = ROLE_OPTIONS.find((o) => o.value === data.get("reviewerRole"))?.value;
    if (!role) {
      setResult({ ok: false, error: "Pick a role.", fieldErrors: { role: "Pick a role." } });
      return;
    }
    start(async () => {
      const next = await addReviewerAction({
        email: String(data.get("reviewerEmail") ?? ""),
        role,
        freelance: data.get("reviewerFreelance") === "on",
        isLead: data.get("reviewerLead") === "on",
      });
      setResult(next);
      if (next.ok) form.reset();
    });
  };

  return (
    <form className={r.formStack} onSubmit={submit}>
      {result && !result.ok && !errors.email ? <Alert tone="error">{result.error}</Alert> : null}
      {result?.ok ? <Alert tone="ok">{result.data.name} is on the roster. Leads can now assign them gates for their role.</Alert> : null}
      <div className={r.addGrid}>
        <TextField
          label="Email"
          name="reviewerEmail"
          type="email"
          autoComplete="off"
          spellCheck={false}
          required
          placeholder="ana@roundpath.tech"
          error={errors.email}
          hint="The email of their RoundPath account. Ask them to sign up first if they have none."
        />
        <SelectField label="Role" name="reviewerRole" options={ROLE_OPTIONS} defaultValue="analyst" error={errors.role} />
      </div>
      <div className={r.checks}>
        <Checkbox name="reviewerFreelance" label="Freelance (sees only the orders they work on)" />
        <Checkbox name="reviewerLead" label="Review lead (assigns gates, gets SLA alerts, runs sampling)" />
      </div>
      <div>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Adding…" : "Add reviewer"}
        </Button>
      </div>
    </form>
  );
}

/** Deactivate (with a confirmation) or reactivate a reviewer. The last active lead stays: someone has to run the roster. */
export function ReviewerActiveButton({
  userId,
  name,
  active,
  openGates,
  lastLead,
}: {
  userId: string;
  name: string;
  active: boolean;
  openGates: number;
  lastLead: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (next: boolean) =>
    start(async () => {
      const result = await setReviewerActiveAction({ userId, active: next });
      if (result.ok) {
        setConfirming(false);
        setError(null);
      } else setError(result.error);
    });

  if (!active) {
    return (
      <span className={r.cellStack}>
        <Button variant="secondary" size="small" disabled={pending} aria-busy={pending} onClick={() => run(true)}>
          {pending ? "Reactivating…" : "Reactivate"}
          <span className="visually-hidden"> {name}</span>
        </Button>
        {error ? (
          <span className={r.actionError} role="alert">
            {error}
          </span>
        ) : null}
      </span>
    );
  }
  if (lastLead) return <span className={r.sub}>The only active lead. Add another lead before deactivating.</span>;
  return (
    <>
      <Button variant="danger" size="small" onClick={() => setConfirming(true)}>
        Deactivate<span className="visually-hidden"> {name}</span>
      </Button>
      <Dialog
        open={confirming}
        onClose={() => {
          setConfirming(false);
          setError(null);
        }}
        title={`Deactivate ${name}?`}
      >
        <div className={r.formStack}>
          <p>
            {name} loses access to the review console straight away. Gates they signed keep their name.
            {openGates > 0 ? ` They hold ${openGates} unsigned gate${openGates === 1 ? "" : "s"}; assign ${openGates === 1 ? "it" : "them"} to someone else.` : ""}
          </p>
          {error ? <Alert tone="error">{error}</Alert> : null}
          <div className={r.dialogActions}>
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button variant="danger" disabled={pending} aria-busy={pending} onClick={() => run(false)}>
              {pending ? "Deactivating…" : "Deactivate"}
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
