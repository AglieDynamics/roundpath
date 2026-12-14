"use client";

import { useEffect, useState, useTransition } from "react";
import { revokeShareAction } from "@/app/(app)/w/[slug]/raise/evaluations/[orderId]/actions";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Alert } from "@/components/ui/States";
import s from "./evaluate.module.css";

type CopyStatus = "idle" | "copied" | "blocked";

/** Copy and revoke for one shared report link. Revoking asks first: it can't be undone. */
export function ShareLinkActions({ slug, shareId, url, recipient, live }: { slug: string; shareId: string; url: string; recipient: string; live: boolean }) {
  const [copy, setCopy] = useState<CopyStatus>("idle");
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (copy === "idle") return;
    const timer = setTimeout(() => setCopy("idle"), 2500);
    return () => clearTimeout(timer);
  }, [copy]);

  if (!live) return null;
  return (
    <>
      <Button
        variant="secondary"
        size="small"
        onClick={() =>
          navigator.clipboard.writeText(url).then(
            () => setCopy("copied"),
            () => setCopy("blocked"),
          )
        }
      >
        Copy link
      </Button>
      <Button variant="ghost" size="small" onClick={() => setConfirming(true)}>
        Turn off
      </Button>
      <span className={s.small} role="status">
        {copy === "copied" ? "Link copied." : copy === "blocked" ? `Copying is blocked here. The link is ${url}` : ""}
      </span>
      <Dialog open={confirming} onClose={() => setConfirming(false)} title="Turn off this link?">
        <div className={s.dialogText}>
          <p>
            {recipient} won’t be able to open the report with it any more. Its view history stays here. To share again, create a new
            link.
          </p>
          {error ? <Alert tone="error">{error}</Alert> : null}
          <div className={s.dialogActions}>
            <Button variant="secondary" onClick={() => setConfirming(false)} disabled={pending}>
              Keep it on
            </Button>
            <Button
              variant="danger"
              disabled={pending}
              aria-busy={pending}
              onClick={() =>
                start(async () => {
                  setError(null);
                  const result = await revokeShareAction(slug, shareId);
                  if (!result.ok) {
                    setError(result.error);
                    return;
                  }
                  setConfirming(false);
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
