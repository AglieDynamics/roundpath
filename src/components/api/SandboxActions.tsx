"use client";

import { useState, useTransition } from "react";
import { createSandboxAction, deleteSandboxAction } from "@/app/(app)/w/[slug]/settings/api/actions";
import settings from "@/components/settings/settings.module.css";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Alert } from "@/components/ui/States";

/** Owner action: creates the sandbox with sample data. */
export function CreateSandboxButton({ slug }: { slug: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className={settings.formStack}>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div>
        <Button
          disabled={pending}
          aria-busy={pending}
          onClick={() =>
            start(async () => {
              setError(null);
              const result = await createSandboxAction(slug);
              if (!result.ok) setError(result.error);
            })
          }
        >
          {pending ? "Creating sandbox…" : "Create sandbox"}
        </Button>
      </div>
    </div>
  );
}

/** Owner action: deletes the sandbox and its data after a confirmation. */
export function DeleteSandboxButton({ slug, sandboxName, testKeys }: { slug: string; sandboxName: string; testKeys: number }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const close = () => {
    setOpen(false);
    setError(null);
  };
  return (
    <>
      <Button variant="danger" onClick={() => setOpen(true)}>
        Delete sandbox
      </Button>
      <Dialog open={open} onClose={close} title="Delete the sandbox?">
        <div className={settings.formStack}>
          <p>
            {sandboxName} and everything in it are deleted: sample applications, deals, positions and its webhook
            endpoints.{" "}
            {testKeys > 0
              ? `Your ${testKeys === 1 ? "test key is" : `${testKeys} test keys are`} revoked too.`
              : "You have no test keys to revoke."}{" "}
            Your live data isn’t touched. You can create a fresh sandbox afterwards.
          </p>
          {error ? <Alert tone="error">{error}</Alert> : null}
          <div className={settings.dialogActions}>
            <Button variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={pending}
              aria-busy={pending}
              onClick={() =>
                start(async () => {
                  const result = await deleteSandboxAction(slug);
                  if (result.ok) close();
                  else setError(result.error);
                })
              }
            >
              {pending ? "Deleting…" : "Delete sandbox"}
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
