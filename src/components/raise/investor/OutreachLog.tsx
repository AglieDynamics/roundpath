"use client";

import { useState, useTransition } from "react";
import { addOutreachAction, deleteOutreachAction } from "@/app/(app)/w/[slug]/raise/investors/[id]/actions";
import { Button } from "@/components/ui/Button";
import { SelectField, TextAreaField, TextField } from "@/components/ui/Field";
import { Pill } from "@/components/ui/Layout";
import { Alert, EmptyState } from "@/components/ui/States";
import type { ActionResult } from "@/lib/action-result";
import { date } from "@/lib/format";
import type { OutreachEntry } from "@/lib/raise/investor-detail";
import { OUTREACH_KIND_LABEL, OUTREACH_KINDS } from "@/lib/raise/outreach-kinds";
import s from "./investor.module.css";

const SOURCE_LABEL: Record<OutreachEntry["source"], string | null> = { manual: null, gmail: "From Gmail", outlook: "From Outlook" };
const DIRECTION_LABEL: Record<string, string> = { outbound: "Sent", inbound: "Received" };

function OutreachForm({ slug, investorId, today }: { slug: string; investorId: string; today: string }) {
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();
  const errors = result && !result.ok ? (result.fieldErrors ?? {}) : {};

  return (
    <form
      className={s.outreachForm}
      aria-label="Log outreach"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = new FormData(form);
        const day = String(data.get("occurredOn") ?? "");
        // Midday in the person's own time zone, so the entry stays on the day they picked.
        const occurredAt = new Date(`${day}T12:00:00`);
        data.set("occurredAt", Number.isNaN(occurredAt.getTime()) ? "" : occurredAt.toISOString());
        data.delete("occurredOn");
        start(async () => {
          const r = await addOutreachAction(slug, investorId, data);
          setResult(r);
          if (r.ok) form.reset();
        });
      }}
    >
      {result && !result.ok ? (
        <div className={s.wide}>
          <Alert tone="error">{result.error}</Alert>
        </div>
      ) : null}
      <SelectField
        label="What happened"
        name="kind"
        defaultValue="email"
        options={OUTREACH_KINDS.map((k) => ({ value: k, label: OUTREACH_KIND_LABEL[k] }))}
        error={errors.kind}
      />
      <TextField label="Date" name="occurredOn" type="date" defaultValue={today} required error={errors.occurredAt} />
      <SelectField
        label="Direction"
        name="direction"
        defaultValue=""
        options={[
          { value: "", label: "Not set" },
          { value: "outbound", label: "Sent by us" },
          { value: "inbound", label: "From the investor" },
        ]}
        error={errors.direction}
      />
      <TextAreaField
        className={s.wide}
        label="Summary"
        name="summary"
        required
        maxLength={2000}
        rows={3}
        placeholder="Sent the deck after the intro call; they asked for the cohort data."
        error={errors.summary}
      />
      <div className={`${s.wide} ${s.formFoot}`}>
        <Button type="submit" disabled={pending}>
          {pending ? "Logging…" : "Log outreach"}
        </Button>
      </div>
    </form>
  );
}

/** Emails, calls, meetings and notes with this investor, newest first, with manual entry. */
export function OutreachLog({
  slug,
  investorId,
  entries,
  today,
  canEdit,
}: {
  slug: string;
  investorId: string;
  entries: OutreachEntry[];
  today: string;
  canEdit: boolean;
}) {
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function remove(entry: OutreachEntry) {
    setError(null);
    setDeletingId(entry.id);
    const r = await deleteOutreachAction(slug, entry.id);
    setDeletingId(null);
    if (!r.ok) setError(r.error);
  }

  return (
    <div className={s.formStack}>
      {canEdit ? <OutreachForm slug={slug} investorId={investorId} today={today} /> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {entries.length === 0 ? (
        <EmptyState title="No outreach logged yet">
          {canEdit ? "Log emails, calls and meetings above to keep the history in one place." : "Emails, calls and meetings appear here once logged."}
        </EmptyState>
      ) : (
        <ol className={s.entries} aria-label="Outreach, newest first">
          {entries.map((entry) => (
            <li key={entry.id}>
              <div className={s.entryHead}>
                <Pill tone="accent">{OUTREACH_KIND_LABEL[entry.kind]}</Pill>
                <time dateTime={entry.occurredOn}>{date(entry.occurredOn)}</time>
                {entry.direction ? <span>{DIRECTION_LABEL[entry.direction] ?? entry.direction}</span> : null}
                {SOURCE_LABEL[entry.source] ? <span>{SOURCE_LABEL[entry.source]}</span> : null}
                {entry.authorName ? <span>by {entry.authorName}</span> : null}
                {canEdit ? (
                  <button
                    type="button"
                    className={s.iconButton}
                    aria-label={`Delete ${OUTREACH_KIND_LABEL[entry.kind].toLowerCase()} from ${date(entry.occurredOn)}`}
                    disabled={deletingId !== null}
                    onClick={() => remove(entry)}
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
                    </svg>
                  </button>
                ) : null}
              </div>
              <p className={s.summary}>{entry.summary}</p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
