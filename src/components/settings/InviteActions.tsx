"use client";

import { useState, useTransition } from "react";
import { resendInviteAction, revokeInviteAction } from "@/app/(app)/w/[slug]/settings/members/actions";
import { Button } from "@/components/ui/Button";
import s from "./settings.module.css";

type Note = { tone: "ok" | "error"; text: string };

/** Owner controls on an invite row: send a fresh link, or revoke. */
export function InviteActions({ slug, invite }: { slug: string; invite: { id: string; email: string } }) {
  const [busy, setBusy] = useState<"resend" | "revoke" | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [pending, start] = useTransition();

  const resend = () => {
    setBusy("resend");
    start(async () => {
      const result = await resendInviteAction(slug, invite.id);
      setNote(result.ok ? { tone: "ok", text: `New link sent to ${result.data.email}.` } : { tone: "error", text: result.error });
      setBusy(null);
    });
  };

  const revoke = () => {
    setBusy("revoke");
    start(async () => {
      const result = await revokeInviteAction(slug, invite.id);
      if (!result.ok) setNote({ tone: "error", text: result.error });
      setBusy(null);
    });
  };

  return (
    <>
      <div className={s.rowActions}>
        <Button variant="secondary" disabled={pending} aria-busy={busy === "resend"} onClick={resend} aria-label={`Resend invite to ${invite.email}`}>
          {busy === "resend" ? "Sending…" : "Resend"}
        </Button>
        <Button variant="danger" disabled={pending} aria-busy={busy === "revoke"} onClick={revoke} aria-label={`Revoke invite to ${invite.email}`}>
          {busy === "revoke" ? "Revoking…" : "Revoke"}
        </Button>
      </div>
      {note ? (
        <p className={`${s.rowNote} ${note.tone === "ok" ? s.noteOk : s.noteError}`} role={note.tone === "ok" ? "status" : "alert"}>
          {note.text}
        </p>
      ) : null}
    </>
  );
}
