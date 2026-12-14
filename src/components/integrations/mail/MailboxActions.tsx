"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { disconnectMailboxAction, rescanMailboxAction } from "@/app/(app)/w/[slug]/settings/connections/actions";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Alert } from "@/components/ui/States";
import { MAILBOX_LABEL, type MailProvider } from "@/lib/integrations/mail/providers";
import s from "./mail.module.css";

function DisconnectConfirm({ slug, provider, onClose }: { slug: string; provider: MailProvider; onClose: () => void }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const mailbox = MAILBOX_LABEL[provider];
  return (
    <div className={s.section}>
      <p>
        RoundPath stops reading {mailbox} and deletes its access straight away. Emails already logged stay on your
        investors’ cards.
      </p>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className={s.actions}>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="danger"
          disabled={pending}
          aria-busy={pending}
          onClick={() =>
            start(async () => {
              const result = await disconnectMailboxAction(slug);
              if (!result.ok) {
                setError(result.error);
                return;
              }
              const query = new URLSearchParams({ disconnected: result.data.provider, revoke: result.data.revoke });
              router.replace(`/w/${slug}/settings/connections?${query.toString()}`);
            })
          }
        >
          {pending ? "Disconnecting…" : `Disconnect ${mailbox}`}
        </Button>
      </div>
    </div>
  );
}

/** Scan again and Disconnect, on the connected mailbox. */
export function MailboxActions({ slug, provider, canRescan }: { slug: string; provider: MailProvider; canRescan: boolean }) {
  const [confirming, setConfirming] = useState(false);
  const [note, setNote] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      {canRescan ? (
        <Button
          variant="secondary"
          size="small"
          disabled={pending}
          aria-busy={pending}
          onClick={() =>
            start(async () => {
              const result = await rescanMailboxAction(slug);
              setNote(
                result.ok
                  ? { tone: "ok", text: "Scanning the last 90 days again. New entries show on investor cards as they’re found." }
                  : { tone: "error", text: result.error },
              );
            })
          }
        >
          {pending ? "Starting…" : "Scan last 90 days again"}
        </Button>
      ) : null}
      <Button variant="danger" size="small" onClick={() => setConfirming(true)}>
        Disconnect
      </Button>
      {note ? (
        <p className={s.actionNote} role={note.tone === "error" ? "alert" : "status"}>
          {note.text}
        </p>
      ) : null}
      <Dialog open={confirming} onClose={() => setConfirming(false)} title={`Disconnect ${MAILBOX_LABEL[provider]}?`}>
        <DisconnectConfirm slug={slug} provider={provider} onClose={() => setConfirming(false)} />
      </Dialog>
    </>
  );
}
