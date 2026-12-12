"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { acceptInviteAction } from "@/app/invite/[token]/actions";
import { Button } from "@/components/ui/Button";
import { Alert } from "@/components/ui/States";
import { authClient } from "@/lib/auth-client";
import s from "./settings.module.css";

export function AcceptInviteButton({ token, workspaceName }: { token: string; workspaceName: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className={s.formStack}>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <Button
        disabled={pending}
        aria-busy={pending}
        onClick={() =>
          start(async () => {
            const result = await acceptInviteAction(token);
            if (!result.ok) setError(result.error);
          })
        }
      >
        {pending ? "Joining…" : `Join ${workspaceName}`}
      </Button>
    </div>
  );
}

/** Signs out and returns to sign-in, so the invite can be opened with the invited email. */
export function SwitchAccountButton({ next }: { next: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const switchAccount = async () => {
    setPending(true);
    setError(null);
    try {
      const { error: signOutError } = await authClient.signOut();
      if (signOutError) {
        setError("We couldn’t sign you out. Try again.");
        setPending(false);
        return;
      }
      router.push(`/sign-in?next=${encodeURIComponent(next)}`);
      router.refresh();
    } catch {
      setError("We couldn’t reach RoundPath. Check your connection and try again.");
      setPending(false);
    }
  };

  return (
    <span className={s.actionWrap}>
      <Button disabled={pending} aria-busy={pending} onClick={switchAccount}>
        {pending ? "Signing out…" : "Sign in with another email"}
      </Button>
      {error ? (
        <span className={s.actionError} role="alert">
          {error}
        </span>
      ) : null}
    </span>
  );
}
