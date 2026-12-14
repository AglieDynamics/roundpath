"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Alert } from "@/components/ui/States";
import type { ActionResult } from "@/lib/action-result";
import s from "./triage.module.css";

/**
 * Turns off the link the founder was sent to their deck scorecard, after a confirmation: it
 * can't be undone, and no later scorecard is sent to them. `turnOff` is bound to the application.
 */
export function FounderLinkOff({ founderName, turnOff }: { founderName: string; turnOff: () => Promise<ActionResult> }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <>
      <Button variant="ghost" size="small" onClick={() => setOpen(true)}>
        Turn off the founder’s link
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Turn off the founder’s link?">
        <div className={s.form}>
          <p>
            {founderName} won’t be able to open the scorecard with it any more, and isn’t sent a new one if you score the application
            again. This can’t be undone.
          </p>
          {error ? <Alert tone="error">{error}</Alert> : null}
          <div className={s.formActions}>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={pending}>
              Keep it on
            </Button>
            <Button
              variant="danger"
              disabled={pending}
              aria-busy={pending}
              onClick={() =>
                start(async () => {
                  setError(null);
                  const result = await turnOff();
                  if (!result.ok) {
                    setError(result.error);
                    return;
                  }
                  setOpen(false);
                })
              }
            >
              {pending ? "Turning off…" : "Turn off link"}
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
