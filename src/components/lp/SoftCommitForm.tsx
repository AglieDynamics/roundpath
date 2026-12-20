"use client";

import { useState } from "react";
import { declineOfferAction, softCommitAction } from "@/app/c/[slug]/actions";
import { field, useActionForm } from "@/components/portfolio/positions/use-action-form";
import hs from "@/components/portfolio/positions/holdings.module.css";
import { Button } from "@/components/ui/Button";
import { TextAreaField, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import { moneyExact } from "@/lib/format";
import s from "./lp.module.css";

type Current = { declined: boolean; amount: number | null; note: string | null } | null;

/** The invitee's soft commitment or decline, changeable while the offer is open. */
export function SoftCommitForm({
  slug,
  currency,
  minimumTicket,
  current,
}: {
  slug: string;
  currency: string;
  minimumTicket: number | null;
  current: Current;
}) {
  const commit = useActionForm();
  const decline = useActionForm();
  const [mode, setMode] = useState<"commit" | "decline">(current?.declined ? "decline" : "commit");
  const [saved, setSaved] = useState<string | null>(null);

  return (
    <div className={hs.form}>
      {saved ? <Alert tone="ok">{saved}</Alert> : null}
      <div className={s.choice} role="group" aria-label="Your response">
        <Button variant={mode === "commit" ? "primary" : "secondary"} aria-pressed={mode === "commit"} onClick={() => setMode("commit")}>
          I’m interested
        </Button>
        <Button variant={mode === "decline" ? "primary" : "secondary"} aria-pressed={mode === "decline"} onClick={() => setMode("decline")}>
          Not this time
        </Button>
      </div>
      {mode === "commit" ? (
        <form
          className={hs.form}
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            setSaved(null);
            commit.run(
              () => softCommitAction(slug, { amount: field(data, "amount"), note: field(data, "note") }),
              () => setSaved("Thanks: your soft commitment is recorded. You can change it until the offer closes."),
            );
          }}
        >
          {commit.failure ? <Alert tone="error">{commit.failure.error}</Alert> : null}
          <TextField
            label={`Amount you’d like to invest (${currency})`}
            name="amount"
            inputMode="decimal"
            required
            autoComplete="off"
            placeholder={minimumTicket ? String(minimumTicket) : "50k"}
            defaultValue={current && !current.declined && current.amount != null ? String(current.amount) : ""}
            hint={minimumTicket ? `Minimum ticket ${moneyExact(minimumTicket, currency)}.` : undefined}
            error={commit.errors.amount}
          />
          <TextAreaField
            label="Note"
            name="note"
            rows={3}
            maxLength={1000}
            defaultValue={current && !current.declined ? (current.note ?? "") : ""}
            hint="Optional, e.g. the entity you’d invest through or questions for the manager."
            error={commit.errors.note}
          />
          <div className={hs.formActions}>
            <Button type="submit" disabled={commit.pending} aria-busy={commit.pending}>
              {commit.pending ? "Saving…" : current && !current.declined ? "Update soft commitment" : "Send soft commitment"}
            </Button>
          </div>
        </form>
      ) : (
        <form
          className={hs.form}
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            setSaved(null);
            decline.run(
              () => declineOfferAction(slug, { note: field(data, "note") }),
              () => setSaved("Thanks for letting them know. You can change your mind until the offer closes."),
            );
          }}
        >
          {decline.failure ? <Alert tone="error">{decline.failure.error}</Alert> : null}
          <TextAreaField
            label="Note"
            name="note"
            rows={3}
            maxLength={1000}
            defaultValue={current?.declined ? (current.note ?? "") : ""}
            hint="Optional"
            error={decline.errors.note}
          />
          <div className={hs.formActions}>
            <Button type="submit" disabled={decline.pending} aria-busy={decline.pending}>
              {decline.pending ? "Saving…" : "Decline this offer"}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
