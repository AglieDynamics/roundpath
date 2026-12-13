"use client";

import { useState, useTransition } from "react";
import {
  moveToScreeningAction,
  passApplicationAction,
  requestMoreInfoAction,
  rescoreApplicationAction,
} from "@/app/(app)/w/[slug]/portfolio/applications/actions";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Checkbox, TextAreaField, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import type { FieldErrors } from "@/lib/action-result";
import { NEXT_STATUSES, PASS_REASON_MAX, REPLY_MAX, type ApplicationStatus } from "@/lib/intake/triage-rules";
import s from "./triage.module.css";

type Props = {
  slug: string;
  applicationId: string;
  status: ApplicationStatus;
  scoringFailed: boolean;
  disabled: boolean;
  founderEmail: string;
  templates: { pass: string; moreInfo: string };
  dealHref: string | null;
};

type Failure = { error: string; fieldErrors: FieldErrors } | null;

/** The decisions a person makes on an application. Nothing here happens on its own. */
export function TriageActions({ slug, applicationId, status, scoringFailed, disabled, founderEmail, templates, dealHref }: Props) {
  const [dialog, setDialog] = useState<"pass" | "more" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const next = NEXT_STATUSES[status];

  const run = (action: () => Promise<{ ok: true } | { ok: false; error: string }>) =>
    start(async () => {
      setError(null);
      const result = await action();
      if (!result.ok) setError(result.error);
    });

  return (
    <div className={s.form}>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className={s.actionBar}>
        {next.includes("screening") ? (
          <Button disabled={disabled || pending} aria-busy={pending} onClick={() => run(() => moveToScreeningAction(slug, applicationId))}>
            Move to screening
          </Button>
        ) : null}
        {next.includes("more_info_requested") ? (
          <Button variant="secondary" disabled={disabled || pending} onClick={() => setDialog("more")}>
            Request more material
          </Button>
        ) : null}
        {next.includes("passed") ? (
          <Button variant="danger" disabled={disabled || pending} onClick={() => setDialog("pass")}>
            Pass
          </Button>
        ) : null}
        {scoringFailed ? (
          <Button variant="ghost" disabled={disabled || pending} onClick={() => run(() => rescoreApplicationAction(slug, applicationId))}>
            Score again
          </Button>
        ) : null}
        {dealHref ? (
          <ButtonLink href={dealHref} variant="ghost">
            Open deal
          </ButtonLink>
        ) : null}
      </div>

      <Dialog open={dialog === "pass"} onClose={() => setDialog(null)} title="Pass on this application">
        <PassForm
          slug={slug}
          applicationId={applicationId}
          founderEmail={founderEmail}
          template={templates.pass}
          onDone={() => setDialog(null)}
        />
      </Dialog>
      <Dialog open={dialog === "more"} onClose={() => setDialog(null)} title="Request more material">
        <MoreInfoForm
          slug={slug}
          applicationId={applicationId}
          founderEmail={founderEmail}
          template={templates.moreInfo}
          onDone={() => setDialog(null)}
        />
      </Dialog>
    </div>
  );
}

type FormProps = { slug: string; applicationId: string; founderEmail: string; template: string; onDone: () => void };

function PassForm({ slug, applicationId, founderEmail, template, onDone }: FormProps) {
  const [reason, setReason] = useState("");
  const [reply, setReply] = useState(template);
  const [sendReply, setSendReply] = useState(true);
  const [failure, setFailure] = useState<Failure>(null);
  const [pending, start] = useTransition();
  const errors = failure?.fieldErrors ?? {};

  return (
    <form
      className={s.form}
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setFailure(null);
          const result = await passApplicationAction(slug, applicationId, { reason, sendReply, reply });
          if (!result.ok) {
            setFailure({ error: result.error, fieldErrors: result.fieldErrors ?? {} });
            return;
          }
          onDone();
        });
      }}
    >
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}
      <TextField
        label="Reason"
        name="reason"
        value={reason}
        maxLength={PASS_REASON_MAX}
        required
        hint="Only your team sees this, e.g. “Too early for our fund”."
        error={errors.reason}
        onChange={(e) => setReason(e.currentTarget.value)}
      />
      <Checkbox label={`Email this reply to ${founderEmail}`} checked={sendReply} onChange={(e) => setSendReply(e.currentTarget.checked)} />
      {sendReply ? (
        <TextAreaField
          label="Reply to the founder"
          name="reply"
          value={reply}
          maxLength={REPLY_MAX}
          hint="Edit it as you like. Replies to it come to your email."
          error={errors.reply}
          onChange={(e) => setReply(e.currentTarget.value)}
        />
      ) : null}
      <div className={s.formActions}>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="danger" disabled={pending} aria-busy={pending}>
          {pending ? "Passing…" : sendReply ? "Pass and send reply" : "Pass"}
        </Button>
      </div>
    </form>
  );
}

function MoreInfoForm({ slug, applicationId, founderEmail, template, onDone }: FormProps) {
  const [message, setMessage] = useState(template);
  const [failure, setFailure] = useState<Failure>(null);
  const [pending, start] = useTransition();

  return (
    <form
      className={s.form}
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setFailure(null);
          const result = await requestMoreInfoAction(slug, applicationId, { message });
          if (!result.ok) {
            setFailure({ error: result.error, fieldErrors: result.fieldErrors ?? {} });
            return;
          }
          onDone();
        });
      }}
    >
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}
      <TextAreaField
        label={`Email to ${founderEmail}`}
        name="message"
        value={message}
        maxLength={REPLY_MAX}
        required
        hint="Say exactly what you need. Replies come to your email."
        error={failure?.fieldErrors.message}
        onChange={(e) => setMessage(e.currentTarget.value)}
      />
      <div className={s.formActions}>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Sending…" : "Send request"}
        </Button>
      </div>
    </form>
  );
}
