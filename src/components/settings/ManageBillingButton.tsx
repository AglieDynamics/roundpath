"use client";

import { openBillingPortalAction } from "@/app/(app)/w/[slug]/settings/billing/actions";
import { Button } from "@/components/ui/Button";
import s from "./settings.module.css";
import { useRedirectAction } from "./use-redirect-action";

/** Opens the Stripe Customer Portal: payment method, invoices, billing details, cancellation. */
export function ManageBillingButton({ slug }: { slug: string }) {
  const { busy, failure, run } = useRedirectAction();
  return (
    <span className={s.actionWrap}>
      <Button variant="secondary" disabled={busy} aria-busy={busy} onClick={() => run(() => openBillingPortalAction(slug))}>
        {busy ? "Opening Stripe…" : "Manage billing"}
      </Button>
      {failure ? (
        <span className={s.actionError} role="alert">
          {failure.error}
        </span>
      ) : null}
    </span>
  );
}
