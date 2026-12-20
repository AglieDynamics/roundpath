"use client";

import { useState, useTransition } from "react";
import { leaveWorkspaceAction } from "@/app/(app)/w/[slug]/settings/members/actions";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Alert } from "@/components/ui/States";
import s from "./settings.module.css";

export function LeaveWorkspace({
  slug,
  workspaceName,
  isLastOwner,
}: {
  slug: string;
  workspaceName: string;
  isLastOwner: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <div className={s.formStack}>
      <p className={s.muted}>
        {isLastOwner
          ? "You’re the only owner. Make someone else an owner before you leave."
          : `You’ll lose access to ${workspaceName} straight away. An owner can invite you back.`}
      </p>
      <div>
        <Button variant="danger" disabled={isLastOwner} onClick={() => setOpen(true)}>
          Leave workspace
        </Button>
      </div>
      <Dialog open={open} onClose={() => setOpen(false)} title={`Leave ${workspaceName}?`}>
        <div className={s.formStack}>
          <p>You’ll lose access straight away, and your seat frees up. An owner can invite you back later.</p>
          {error ? <Alert tone="error">{error}</Alert> : null}
          <div className={s.dialogActions}>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Stay
            </Button>
            <Button
              variant="danger"
              disabled={pending}
              aria-busy={pending}
              onClick={() =>
                start(async () => {
                  const result = await leaveWorkspaceAction(slug);
                  if (!result.ok) setError(result.error);
                })
              }
            >
              {pending ? "Leaving…" : "Leave workspace"}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
