"use client";

import { useState, type ReactNode } from "react";
import { deleteAccountAction } from "@/app/account/actions";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { confirmsEmail } from "@/lib/account/confirmation";
import { TypeToConfirm } from "./TypeToConfirm";

/** The account's delete button and its type-your-email confirmation. Off while `blocked`. */
export function DeleteAccount({ email, consequence, blocked }: { email: string; consequence: ReactNode; blocked: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <Button variant="danger" disabled={blocked} onClick={() => setOpen(true)}>
        Delete account
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Delete your account?">
        <TypeToConfirm
          consequence={consequence}
          field="email"
          expected={email}
          matches={(typed) => confirmsEmail(typed, email)}
          inputMode="email"
          submitLabel="Delete account"
          pendingLabel="Deleting…"
          onConfirm={(typed) => deleteAccountAction({ email: typed })}
          onCancel={() => setOpen(false)}
        />
      </Dialog>
    </div>
  );
}
