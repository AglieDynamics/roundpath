"use client";

import { useEffect, useState, useTransition } from "react";
import { resendGrantInvitationAction, revokeGrantAction } from "@/app/(app)/w/[slug]/raise/data-room/actions";
import { Button } from "@/components/ui/Button";
import ui from "@/components/ui/ui.module.css";

/** One click ends the grant: the room, its files and any open viewer stop working at once. */
export function RevokeGrantButton({
  slug,
  grantId,
  recipient,
  disabled,
}: {
  slug: string;
  grantId: string;
  recipient: string;
  disabled: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <Button
        variant="danger"
        disabled={disabled || pending}
        aria-busy={pending}
        aria-label={`Revoke access for ${recipient}`}
        onClick={() =>
          start(async () => {
            const result = await revokeGrantAction(slug, grantId);
            setError(result.ok ? null : result.error);
          })
        }
      >
        {pending ? "Revoking…" : "Revoke"}
      </Button>
      {error ? (
        <span className={ui.error} role="alert">
          {error}
        </span>
      ) : null}
    </>
  );
}

type ResendState = { status: "idle" } | { status: "sent" } | { status: "failed"; error: string };

/** Emails the room link to the grant's address again. */
export function ResendInviteButton({ slug, grantId, disabled }: { slug: string; grantId: string; disabled: boolean }) {
  const [state, setState] = useState<ResendState>({ status: "idle" });
  const [pending, start] = useTransition();

  useEffect(() => {
    if (state.status !== "sent") return;
    const timer = window.setTimeout(() => setState({ status: "idle" }), 4000);
    return () => window.clearTimeout(timer);
  }, [state]);

  return (
    <>
      <Button
        variant="secondary"
        disabled={disabled || pending}
        aria-busy={pending}
        onClick={() =>
          start(async () => {
            const result = await resendGrantInvitationAction(slug, grantId);
            setState(result.ok ? { status: "sent" } : { status: "failed", error: result.error });
          })
        }
      >
        {pending ? "Sending…" : state.status === "sent" ? "Invitation sent" : "Resend invitation"}
      </Button>
      <span role="status" className={state.status === "failed" ? ui.error : "visually-hidden"}>
        {state.status === "sent" ? "Invitation sent" : state.status === "failed" ? state.error : ""}
      </span>
    </>
  );
}
