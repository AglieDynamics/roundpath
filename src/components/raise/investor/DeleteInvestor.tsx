"use client";

import { useState, useTransition } from "react";
import { deleteInvestorAction } from "@/app/(app)/w/[slug]/raise/investors/[id]/actions";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Alert } from "@/components/ui/States";
import s from "./investor.module.css";

/** Deletes the investor from the board after confirmation, then returns to the pipeline. */
export function DeleteInvestor({ slug, investorId, name }: { slug: string; investorId: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <>
      <Button variant="danger" onClick={() => setOpen(true)}>
        Delete investor
      </Button>
      <Dialog
        open={open}
        onClose={() => {
          setOpen(false);
          setError(null);
        }}
        title={`Delete ${name}?`}
      >
        <div className={s.formStack}>
          <p>
            This removes {name} from your board with its outreach log and stage history. Tasks about this investor
            stay on your task list. You can’t undo this.
          </p>
          {error ? <Alert tone="error">{error}</Alert> : null}
          <div className={s.formFoot}>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={pending}>
              Keep investor
            </Button>
            <Button
              variant="danger"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await deleteInvestorAction(slug, investorId);
                  if (!r.ok) setError(r.error);
                })
              }
            >
              {pending ? "Deleting…" : "Delete investor"}
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
