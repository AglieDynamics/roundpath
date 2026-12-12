"use client";

import { useState, useTransition } from "react";
import {
  createSubmissionAction,
  deleteSubmissionAction,
  updateSubmissionAction,
} from "@/app/(app)/w/[slug]/raise/submissions/actions";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { SelectField, TextAreaField, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import type { FieldErrors } from "@/lib/action-result";
import { isoDate } from "@/lib/format";
import { versionLabel } from "@/lib/raise/decks-rules";
import {
  LOGGABLE_CHANNELS,
  REPLY_STATUSES,
  SUBMISSION_CHANNEL_LABEL,
  SUBMISSION_STATUSES,
  SUBMISSION_STATUS_LABEL,
  type SubmissionChannel,
  type SubmissionStatus,
} from "@/lib/raise/submission-rules";
import s from "./submissions.module.css";

export type DeckChoice = { id: string; label: string; version: number };
export type InvestorChoice = { id: string; name: string };
export type EditableSubmission = {
  id: string;
  target: string;
  channel: SubmissionChannel;
  submittedOn: string;
  deckId: string | null;
  raiseInvestorId: string | null;
  status: SubmissionStatus;
  respondedOn: string | null;
  decision: string | null;
  reason: string | null;
  notes: string | null;
};

type Choices = { decks: DeckChoice[]; investors: InvestorChoice[] };
type FormError = { error: string; fieldErrors: FieldErrors } | null;

export function NewSubmissionButton({ slug, disabled, ...choices }: { slug: string; disabled: boolean } & Choices) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={disabled}>
        Log a submission
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Log a submission">
        <SubmissionForm slug={slug} {...choices} onDone={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

export function EditSubmissionButton({
  slug,
  submission,
  disabled,
  ...choices
}: { slug: string; submission: EditableSubmission; disabled: boolean } & Choices) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" onClick={() => setOpen(true)} disabled={disabled} aria-label={`Update ${submission.target}`}>
        Update
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Update submission">
        <SubmissionForm slug={slug} {...choices} initial={submission} onDone={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

function SubmissionForm({
  slug,
  decks,
  investors,
  initial,
  onDone,
}: Choices & { slug: string; initial?: EditableSubmission; onDone: () => void }) {
  const today = isoDate(new Date());
  const [target, setTarget] = useState(initial?.target ?? "");
  const [channel, setChannel] = useState<SubmissionChannel>(initial?.channel ?? "fund_portal");
  const [status, setStatus] = useState<SubmissionStatus>(initial?.status ?? "submitted");
  const [respondedOn, setRespondedOn] = useState(initial?.respondedOn ?? "");
  const [failure, setFailure] = useState<FormError>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, start] = useTransition();
  const errors = failure?.fieldErrors ?? {};

  const channels: readonly SubmissionChannel[] =
    initial && !LOGGABLE_CHANNELS.includes(initial.channel) ? [...LOGGABLE_CHANNELS, initial.channel] : LOGGABLE_CHANNELS;

  const remove = () =>
    start(async () => {
      if (!initial) return;
      const result = await deleteSubmissionAction(slug, initial.id);
      if (!result.ok) {
        setFailure({ error: result.error, fieldErrors: {} });
        return;
      }
      onDone();
    });

  return (
    <form
      className={s.form}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const field = (name: string) => String(data.get(name) ?? "");
        const input = {
          target,
          channel,
          submittedOn: field("submittedOn"),
          deckId: field("deckId"),
          raiseInvestorId: field("raiseInvestorId"),
          status,
          respondedOn,
          decision: field("decision"),
          reason: field("reason"),
          notes: field("notes"),
        };
        start(async () => {
          const result = initial
            ? await updateSubmissionAction(slug, initial.id, input)
            : await createSubmissionAction(slug, input);
          if (!result.ok) {
            setFailure({ error: result.error, fieldErrors: result.fieldErrors ?? {} });
            return;
          }
          onDone();
        });
      }}
    >
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}

      {investors.length > 0 ? (
        <SelectField
          label="Investor on your pipeline"
          name="raiseInvestorId"
          defaultValue={initial?.raiseInvestorId ?? ""}
          options={[{ value: "", label: "Not linked" }, ...investors.map((i) => ({ value: i.id, label: i.name }))]}
          hint="Optional. Links the submission to the investor’s card."
          error={errors.raiseInvestorId}
          onChange={(e) => {
            const name = investors.find((i) => i.id === e.currentTarget.value)?.name;
            if (name && target.trim() === "") setTarget(name);
          }}
        />
      ) : null}

      <TextField
        label="Submitted to"
        name="target"
        value={target}
        onChange={(e) => setTarget(e.currentTarget.value)}
        required
        maxLength={120}
        placeholder="Seedcamp application, Northfield Capital portal"
        error={errors.target}
      />

      <div className={s.grid2}>
        <SelectField
          label="Channel"
          name="channel"
          value={channel}
          options={channels.map((c) => ({ value: c, label: SUBMISSION_CHANNEL_LABEL[c] }))}
          error={errors.channel}
          onChange={(e) => {
            const next = channels.find((c) => c === e.currentTarget.value);
            if (next) setChannel(next);
          }}
        />
        <TextField
          label="Date submitted"
          name="submittedOn"
          type="date"
          defaultValue={initial?.submittedOn ?? today}
          max={today}
          required
          error={errors.submittedOn}
        />
      </div>

      <SelectField
        label="Deck version sent"
        name="deckId"
        defaultValue={initial?.deckId ?? decks[0]?.id ?? ""}
        options={[
          { value: "", label: "No deck" },
          ...decks.map((d) => ({ value: d.id, label: `${versionLabel(d.version)} · ${d.label}` })),
        ]}
        error={errors.deckId}
      />

      <TextAreaField
        label="Notes"
        name="notes"
        defaultValue={initial?.notes ?? ""}
        maxLength={2000}
        rows={2}
        error={errors.notes}
      />

      <fieldset className={s.fieldset}>
        <legend>Response</legend>
        <div className={s.grid2}>
          <SelectField
            label="Status"
            name="status"
            value={status}
            options={SUBMISSION_STATUSES.map((v) => ({ value: v, label: SUBMISSION_STATUS_LABEL[v] }))}
            error={errors.status}
            onChange={(e) => {
              const next = SUBMISSION_STATUSES.find((v) => v === e.currentTarget.value);
              if (!next) return;
              setStatus(next);
              if (REPLY_STATUSES.includes(next) && respondedOn === "") setRespondedOn(today);
            }}
          />
          <TextField
            label="Response date"
            name="respondedOn"
            type="date"
            value={respondedOn}
            max={today}
            onChange={(e) => setRespondedOn(e.currentTarget.value)}
            error={errors.respondedOn}
          />
        </div>
        <TextField
          label="Decision"
          name="decision"
          defaultValue={initial?.decision ?? ""}
          maxLength={120}
          placeholder="Partner meeting, pass for now"
          error={errors.decision}
        />
        <TextAreaField
          label="Reason"
          name="reason"
          defaultValue={initial?.reason ?? ""}
          maxLength={1000}
          rows={2}
          hint="What they said, in their words if you have them."
          error={errors.reason}
        />
      </fieldset>

      <div className={s.formActions}>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Saving…" : initial ? "Save changes" : "Log submission"}
        </Button>
      </div>

      {initial ? (
        <div className={s.danger}>
          {confirmDelete ? (
            <>
              <Alert tone="warn" title="Delete this submission?">
                It’s removed from the tracker and its reminder is cancelled. This can’t be undone.
              </Alert>
              <div className={s.formActions}>
                <Button variant="secondary" onClick={() => setConfirmDelete(false)} disabled={pending}>
                  Keep it
                </Button>
                <Button variant="danger" onClick={remove} disabled={pending} aria-busy={pending}>
                  {pending ? "Deleting…" : "Delete submission"}
                </Button>
              </div>
            </>
          ) : (
            <div>
              <Button variant="danger" onClick={() => setConfirmDelete(true)}>
                Delete submission
              </Button>
            </div>
          )}
        </div>
      ) : null}
    </form>
  );
}
