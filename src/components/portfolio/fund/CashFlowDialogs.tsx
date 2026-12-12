"use client";

import { useState } from "react";
import { createCashFlowAction, deleteCashFlowAction, updateCashFlowAction } from "@/app/(app)/w/[slug]/portfolio/fund/actions";
import { DialogButton } from "@/components/portfolio/positions/DialogButton";
import { field, useActionForm } from "@/components/portfolio/positions/use-action-form";
import hs from "@/components/portfolio/positions/holdings.module.css";
import { Button } from "@/components/ui/Button";
import { SelectField, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import { isoDate, moneyExact } from "@/lib/format";
import { CASH_FLOW_KIND_LABEL, LEDGER_KINDS, linksToPosition, type LedgerKind } from "@/lib/portfolio/cash-flows-rules";

export type LedgerEntryValues = {
  id: string;
  kind: LedgerKind;
  flowDate: string;
  amount: number;
  positionId: string | null;
  note: string | null;
};
export type PositionChoice = { id: string; label: string };

type Context = { slug: string; vehicleId: string; currency: string; positions: PositionChoice[] };

function CashFlowForm({ context, entry, onDone }: { context: Context; entry: LedgerEntryValues | null; onDone: () => void }) {
  const { pending, failure, errors, run } = useActionForm();
  const [kind, setKind] = useState<LedgerKind>(entry?.kind ?? "investment");
  const withPosition = linksToPosition(kind);

  return (
    <form
      className={hs.form}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const input = {
          vehicleId: context.vehicleId,
          kind,
          flowDate: field(data, "flowDate"),
          amount: field(data, "amount"),
          positionId: withPosition ? field(data, "positionId") : "",
          note: field(data, "note"),
        };
        run<unknown>(
          () => (entry ? updateCashFlowAction(context.slug, entry.id, input) : createCashFlowAction(context.slug, input)),
          onDone,
        );
      }}
    >
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}
      <div className={hs.grid2}>
        <SelectField
          label="Kind"
          name="kind"
          value={kind}
          onChange={(e) => {
            const next = LEDGER_KINDS.find((k) => k === e.currentTarget.value);
            if (next) setKind(next);
          }}
          options={LEDGER_KINDS.map((k) => ({ value: k, label: CASH_FLOW_KIND_LABEL[k] }))}
          error={errors.kind}
        />
        <TextField
          label="Date"
          name="flowDate"
          type="date"
          max={isoDate(new Date())}
          required
          defaultValue={entry?.flowDate}
          error={errors.flowDate}
        />
      </div>
      <TextField
        label={`Amount (${context.currency})`}
        name="amount"
        inputMode="decimal"
        required
        defaultValue={entry ? String(entry.amount) : ""}
        placeholder="50k"
        hint="Always positive: the kind says which way the money went."
        error={errors.amount}
      />
      {withPosition ? (
        <SelectField
          label="Position"
          name="positionId"
          defaultValue={entry?.positionId ?? ""}
          options={[{ value: "", label: "Not linked" }, ...context.positions.map((p) => ({ value: p.id, label: p.label }))]}
          hint="Optional. Links the entry to the holding it paid for or came from."
          error={errors.positionId}
        />
      ) : null}
      <TextField label="Note" name="note" maxLength={500} defaultValue={entry?.note ?? ""} hint="Optional" error={errors.note} />
      <div className={hs.formActions}>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Saving…" : entry ? "Save entry" : "Add entry"}
        </Button>
      </div>
    </form>
  );
}

function DeleteEntry({ context, entry, onDone }: { context: Context; entry: LedgerEntryValues; onDone: () => void }) {
  const { pending, failure, run } = useActionForm();
  return (
    <div className={hs.form}>
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}
      <p>
        Delete this {CASH_FLOW_KIND_LABEL[entry.kind].toLowerCase()} of {moneyExact(entry.amount, context.currency)}? Fund metrics
        are recalculated without it.
      </p>
      <div className={hs.formActions}>
        <Button variant="secondary" onClick={onDone}>
          Keep it
        </Button>
        <Button
          variant="danger"
          disabled={pending}
          onClick={() => run(() => deleteCashFlowAction(context.slug, entry.id), onDone)}
        >
          {pending ? "Deleting…" : "Delete entry"}
        </Button>
      </div>
    </div>
  );
}

export function AddCashFlowButton({ context, disabled }: { context: Context; disabled: boolean }) {
  return (
    <DialogButton label="Add entry" title="Add a ledger entry" disabled={disabled}>
      {(close) => <CashFlowForm context={context} entry={null} onDone={close} />}
    </DialogButton>
  );
}

export function LedgerEntryActions({
  context,
  entry,
  disabled,
  name,
}: {
  context: Context;
  entry: LedgerEntryValues;
  disabled: boolean;
  name: string;
}) {
  return (
    <span className={hs.rowActions}>
      <DialogButton
        label="Edit"
        title="Edit ledger entry"
        size="small"
        variant="ghost"
        disabled={disabled}
        accessibleName={`Edit ${name}`}
      >
        {(close) => <CashFlowForm context={context} entry={entry} onDone={close} />}
      </DialogButton>
      <DialogButton
        label="Delete"
        title="Delete ledger entry"
        size="small"
        variant="ghost"
        disabled={disabled}
        accessibleName={`Delete ${name}`}
      >
        {(close) => <DeleteEntry context={context} entry={entry} onDone={close} />}
      </DialogButton>
    </span>
  );
}
