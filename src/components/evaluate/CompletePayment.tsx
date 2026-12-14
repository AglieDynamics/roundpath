"use client";

import { useState, useTransition } from "react";
import { payOrderAction } from "@/app/(app)/w/[slug]/raise/evaluations/[orderId]/actions";
import { Button } from "@/components/ui/Button";
import { Alert } from "@/components/ui/States";

/** Opens Stripe Checkout for an unpaid Premium order (its open session, or a new one). */
export function CompletePayment({ slug, orderId, label }: { slug: string; orderId: string; label: string }) {
  const [error, setError] = useState<string | null>(null);
  const [redirecting, setRedirecting] = useState(false);
  const [pending, start] = useTransition();
  const busy = pending || redirecting;
  return (
    <>
      <Button
        onClick={() =>
          start(async () => {
            setError(null);
            const result = await payOrderAction(slug, orderId);
            if (!result.ok) {
              setError(result.error);
              return;
            }
            setRedirecting(true);
            window.location.assign(result.data.url);
          })
        }
        disabled={busy}
        aria-busy={busy}
      >
        {busy ? "Opening payment…" : label}
      </Button>
      {error ? <Alert tone="error">{error}</Alert> : null}
    </>
  );
}
