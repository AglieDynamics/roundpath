"use client";

import { useState, useTransition } from "react";
import { acceptPortalInviteAction } from "@/app/lp/invite/[token]/actions";
import hs from "@/components/portfolio/positions/holdings.module.css";
import { Button } from "@/components/ui/Button";
import { Alert } from "@/components/ui/States";

export function AcceptPortalInvite({ token, managerName }: { token: string; managerName: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className={hs.form}>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <Button
        disabled={pending}
        aria-busy={pending}
        onClick={() =>
          start(async () => {
            const result = await acceptPortalInviteAction(token);
            if (!result.ok) setError(result.error);
          })
        }
      >
        {pending ? "Opening…" : `Open ${managerName}’s LP portal`}
      </Button>
    </div>
  );
}
