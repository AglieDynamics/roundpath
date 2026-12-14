"use client";

import { useState } from "react";
import { deleteFlowAction, sendNoticeAction, settleFlowAction } from "@/app/(app)/w/[slug]/portfolio/lps/actions";
import { DialogButton } from "@/components/portfolio/positions/DialogButton";
import { field, useActionForm } from "@/components/portfolio/positions/use-action-form";
import hs from "@/components/portfolio/positions/holdings.module.css";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import { dateTime, isoDate, moneyExact } from "@/lib/format";
import type { LpFlowKind } from "@/lib/lp/capital-account";
import { LP_FLOW_LABEL, SETTLE_LABEL } from "@/lib/lp/rules";

export type FlowActionTarget = {
  id: string;
  kind: LpFlowKind;
  settled: boolean;
  amount: number;
  currency: string;
  lpName: string;
  noticeSentAt: Date | null;
};

function SettleForm({ slug, flow, onDone }: { slug: string; flow: FlowActionTarget; onDone: () => void }) {
  const { pending, failure, errors, run } = useActionForm();
  const received = flow.kind === "capital_call";
  return (
    <form
      className={hs.form}
      onSubmit={(e) => {
        e.preventDefault();
        const settledOn = field(new FormData(e.currentTarget), "settledOn");
        run(() => settleFlowAction(slug, flow.id, { settledOn }), onDone);
      }}
    >
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}
      <p>
        {received ? "Record that" : "Record that you paid"} {moneyExact(flow.amount, flow.currency)}{" "}
        {received ? `from ${flow.lpName} arrived` : `to ${flow.lpName}`}. It then counts as {received ? "paid in" : "distributed"} from this date.
      </p>
      <TextField
        label={received ? "Date received" : "Date paid"}
        name="settledOn"
        type="date"
        required
        max={isoDate(new Date())}
        defaultValue={isoDate(new Date())}
        error={errors.settledOn}
      />
      <div className={hs.formActions}>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Saving…" : SETTLE_LABEL[flow.kind]}
        </Button>
      </div>
    </form>
  );
}

function DeleteForm({ slug, flow, onDone }: { slug: string; flow: FlowActionTarget; onDone: () => void }) {
  const { pending, failure, run } = useActionForm();
  return (
    <div className={hs.form}>
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}
      <p>
        Delete this {LP_FLOW_LABEL[flow.kind].toLowerCase()} of {moneyExact(flow.amount, flow.currency)} for {flow.lpName}? Their capital
        account is recalculated without it. Statements already generated keep the figures they were frozen with.
      </p>
      <div className={hs.formActions}>
        <Button variant="secondary" onClick={onDone}>
          Keep it
        </Button>
        <Button variant="danger" disabled={pending} aria-busy={pending} onClick={() => run(() => deleteFlowAction(slug, flow.id), onDone)}>
          {pending ? "Deleting…" : "Delete"}
        </Button>
      </div>
    </div>
  );
}

function NoticeButton({ slug, flow, disabled, name }: { slug: string; flow: FlowActionTarget; disabled: boolean; name: string }) {
  const { pending, failure, run } = useActionForm();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const label = flow.noticeSentAt ? "Resend notice" : "Send notice";
  return (
    <>
      <Button
        variant="ghost"
        size="small"
        disabled={disabled || pending}
        aria-busy={pending}
        aria-label={`${label} for ${name}`}
        title={flow.noticeSentAt ? `Last sent ${dateTime(flow.noticeSentAt)}` : undefined}
        onClick={() => run(() => sendNoticeAction(slug, flow.id), (data) => setSentTo(data.email))}
      >
        {pending ? "Sending…" : label}
      </Button>
      <span className="visually-hidden" role="status">
        {sentTo ? `Notice queued for ${sentTo}` : ""}
      </span>
      {failure ? (
        <span className={hs.sub} role="alert">
          {failure.error}
        </span>
      ) : null}
    </>
  );
}

/** Settle, notify or delete one LP call or distribution. */
export function FlowActions({ slug, flow, disabled }: { slug: string; flow: FlowActionTarget; disabled: boolean }) {
  const name = `${LP_FLOW_LABEL[flow.kind].toLowerCase()} for ${flow.lpName}`;
  return (
    <span className={hs.rowActions}>
      {flow.settled ? null : (
        <>
          <DialogButton
            label={SETTLE_LABEL[flow.kind]}
            title={`${SETTLE_LABEL[flow.kind]}: ${flow.lpName}`}
            size="small"
            variant="secondary"
            disabled={disabled}
            accessibleName={`${SETTLE_LABEL[flow.kind]}: ${name}`}
          >
            {(close) => <SettleForm slug={slug} flow={flow} onDone={close} />}
          </DialogButton>
          <NoticeButton slug={slug} flow={flow} disabled={disabled} name={name} />
        </>
      )}
      <DialogButton label="Delete" title={`Delete ${name}`} size="small" variant="ghost" disabled={disabled} accessibleName={`Delete ${name}`}>
        {(close) => <DeleteForm slug={slug} flow={flow} onDone={close} />}
      </DialogButton>
    </span>
  );
}
