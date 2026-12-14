"use client";

import { useState, type ReactNode } from "react";
import { deleteWorkspaceAction } from "@/app/(app)/w/[slug]/settings/delete-actions";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { confirmsWorkspaceName } from "@/lib/account/confirmation";
import { TypeToConfirm } from "./TypeToConfirm";

/** The owner's delete button and its type-the-name confirmation. Off while `blocked`. */
export function DeleteWorkspace({
  slug,
  workspaceName,
  consequence,
  blocked,
}: {
  slug: string;
  workspaceName: string;
  consequence: ReactNode;
  blocked: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <Button variant="danger" disabled={blocked} onClick={() => setOpen(true)}>
        Delete workspace
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`Delete ${workspaceName}?`}>
        <TypeToConfirm
          consequence={consequence}
          field="name"
          expected={workspaceName}
          matches={(typed) => confirmsWorkspaceName(typed, workspaceName)}
          submitLabel="Delete workspace"
          pendingLabel="Deleting…"
          onConfirm={(name) => deleteWorkspaceAction(slug, { name })}
          onCancel={() => setOpen(false)}
        />
      </Dialog>
    </div>
  );
}
