"use client";

import { useState, useTransition } from "react";
import { payOrderAction } from "@/app/(app)/w/[slug]/raise/evaluations/[orderId]/actions";
import { Button } from "@/components/ui/Button";
import { Alert } from "@/components/ui/States";
import type { ActionResult } from "@/lib/action-result";

/** Opens Checkout for the order: a server action, bound to what it pays for, that returns the payment page's URL. */
export type PayAction = () => Promise<ActionResult<{ url: string }>>;

/** The founder's order (paid through its own action), or `pay` for anything else, e.g. an investor's review of an application. */
type Target = { slug: string; orderId: string } | { pay: PayAction };

/** Opens Stripe Checkout for an unpaid Premium order (its open session, or a new one). */
export function CompletePayment({ label, ...target }: { label: string } & Target) {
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
            const result = await ("pay" in target ? target.pay() : payOrderAction(target.slug, target.orderId));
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
