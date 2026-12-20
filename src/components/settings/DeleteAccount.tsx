"use client";

import { useState, type ReactNode } from "react";
import { deleteAccountAction } from "@/app/account/actions";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Dialog } from "@/components/ui/Dialog";
import { confirmsEmail, RECENT_SIGN_IN_MINUTES, type AccountReauth } from "@/lib/account/confirmation";
import { SwitchAccountButton } from "./AcceptInvite";
import { TypeToConfirm } from "./TypeToConfirm";
import s from "./settings.module.css";

const RETURN_TO = "/account";

/** For accounts without a password whose sign-in is too old: sign in again, then come back. */
function SignInAgain({ onCancel }: { onCancel: () => void }) {
  return (
    <div className={s.formStack}>
      <p>
        For your safety, deleting your account needs a sign-in from the last {RECENT_SIGN_IN_MINUTES} minutes. Sign in
        again the way you usually do, and you’ll come back to this page.
      </p>
      <div className={s.dialogActions}>
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <SwitchAccountButton next={RETURN_TO} label="Sign in again" />
      </div>
    </div>
  );
}

/**
 * The account's delete button and its confirmation: type your email, and enter your password
 * (or, without one, have signed in within the last few minutes). Off while `blocked`.
 */
export function DeleteAccount({
  email,
  consequence,
  blocked,
  reauth,
}: {
  email: string;
  consequence: ReactNode;
  blocked: boolean;
  /** What proves it's the person, as of when the page was loaded; the action checks again. */
  reauth: AccountReauth;
}) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const close = () => {
    setOpen(false);
    setPassword("");
  };
  return (
    <div>
      <Button variant="danger" disabled={blocked} onClick={() => setOpen(true)}>
        Delete account
      </Button>
      <Dialog open={open} onClose={close} title="Delete your account?">
        {reauth === "sign_in_again" ? (
          <SignInAgain onCancel={close} />
        ) : (
          <TypeToConfirm
            consequence={consequence}
            field="email"
            expected={email}
            matches={(typed) => confirmsEmail(typed, email)}
            inputMode="email"
            submitLabel="Delete account"
            pendingLabel="Deleting…"
            onConfirm={(typed) => deleteAccountAction({ email: typed, password })}
            onCancel={close}
            extraReady={reauth !== "password" || password !== ""}
            extraFields={(errors) =>
              reauth === "password" ? (
                <TextField
                  label="Your password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.currentTarget.value)}
                  required
                  error={errors?.password}
                />
              ) : errors?.signIn ? (
                <div>
                  <SwitchAccountButton next={RETURN_TO} label="Sign in again" />
                </div>
              ) : null
            }
          />
        )}
      </Dialog>
    </div>
  );
}
