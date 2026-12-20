"use client";

import { useState, useTransition } from "react";
import { sendRoomCodeAction, verifyRoomCodeAction } from "@/app/room/[slug]/actions";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import v from "@/components/viewer/viewer.module.css";
import type { ActionResult } from "@/lib/action-result";
import { ROOM_CODE_LENGTH, ROOM_CODE_TTL_MINUTES } from "@/lib/raise/data-room-rules";
import s from "./room.module.css";

type Failure = Extract<ActionResult, { ok: false }>;

/** Room for the spaces or dashes people paste with a code; the server keeps only the digits. */
const CODE_INPUT_MAX = ROOM_CODE_LENGTH + 6;

/**
 * Email verification for a data room: email a one-time code to the address the room was
 * shared with, then type it. On a match the action sets the access cookie and the page
 * re-renders as the room.
 */
export function VerifyGate({
  slug,
  company,
  maskedEmail,
  codeSent,
}: {
  slug: string;
  company: string;
  /** The grant's email with most of it hidden, e.g. j•••@fund.vc. */
  maskedEmail: string;
  /** A code was already emailed to this browser in the last few minutes. */
  codeSent: boolean;
}) {
  const [step, setStep] = useState<"send" | "enter">(codeSent ? "enter" : "send");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [resent, setResent] = useState(false);
  const [pending, start] = useTransition();

  const send = (again: boolean) =>
    start(async () => {
      const result = await sendRoomCodeAction(slug);
      if (!result.ok) {
        setFailure(result);
        return;
      }
      setFailure(null);
      setResent(again);
      setStep("enter");
    });

  if (step === "send") {
    return (
      <>
        <h1>Confirm your email</h1>
        <p>
          {company} shared this data room with <b>{maskedEmail}</b>. We’ll email that address a {ROOM_CODE_LENGTH}-digit
          code to open it.
        </p>
        {failure ? <Alert tone="error">{failure.error}</Alert> : null}
        <div className={s.gateActions}>
          <Button onClick={() => send(false)} disabled={pending} aria-busy={pending}>
            {pending ? "Sending…" : "Email me a code"}
          </Button>
          <p className={s.small}>Not your address? Ask {company} to share the data room with you.</p>
        </div>
      </>
    );
  }

  return (
    <>
      <h1>Enter your code</h1>
      <p>
        We sent a {ROOM_CODE_LENGTH}-digit code to <b>{maskedEmail}</b>. It works for {ROOM_CODE_TTL_MINUTES} minutes, in
        this browser.
      </p>
      <form
        className={v.form}
        onSubmit={(e) => {
          e.preventDefault();
          const code = String(new FormData(e.currentTarget).get("code") ?? "");
          start(async () => {
            const result = await verifyRoomCodeAction(slug, { code });
            setFailure(result.ok ? null : result);
          });
        }}
      >
        {resent && !failure ? <Alert tone="ok">We sent a new code. Use the latest email.</Alert> : null}
        {failure && !failure.fieldErrors?.code ? <Alert tone="error">{failure.error}</Alert> : null}
        <TextField
          label="Code"
          name="code"
          className={s.codeInput}
          inputMode="numeric"
          autoComplete="one-time-code"
          spellCheck={false}
          required
          maxLength={CODE_INPUT_MAX}
          error={failure?.fieldErrors?.code}
        />
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Checking…" : "Open data room"}
        </Button>
        <Button variant="ghost" onClick={() => send(true)} disabled={pending}>
          Send a new code
        </Button>
      </form>
    </>
  );
}
