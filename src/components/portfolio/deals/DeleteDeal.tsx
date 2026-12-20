"use client";

import { useState, useTransition } from "react";
import { deleteDealAction } from "@/app/(app)/w/[slug]/portfolio/deals/[id]/actions";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Alert } from "@/components/ui/States";
import s from "./deals.module.css";

/** Deletes the deal after confirmation, then returns to the pipeline. */
export function DeleteDeal({ slug, dealId, companyName }: { slug: string; dealId: string; companyName: string }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <>
      <Button variant="danger" onClick={() => setOpen(true)}>
        Delete deal
      </Button>
      <Dialog
        open={open}
        onClose={() => {
          setOpen(false);
          setError(null);
        }}
        title={`Delete ${companyName}?`}
      >
        <div className={s.stack}>
          <p>
            This removes {companyName} from your pipeline with its checklist, IC memo and documents. To keep a record,
            move it to Passed instead. You can’t undo this.
          </p>
          {error ? <Alert tone="error">{error}</Alert> : null}
          <div className={s.formFoot}>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={pending}>
              Keep deal
            </Button>
            <Button
              variant="danger"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await deleteDealAction(slug, dealId);
                  if (!r.ok) setError(r.error);
                })
              }
            >
              {pending ? "Deleting…" : "Delete deal"}
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
