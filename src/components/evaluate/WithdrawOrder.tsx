"use client";

import { useState, useTransition } from "react";
import { withdrawOrderAction } from "@/app/(app)/w/[slug]/raise/evaluations/[orderId]/actions";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Alert } from "@/components/ui/States";
import type { WithdrawalTerms } from "@/lib/evaluate/premium";
import { moneyExact } from "@/lib/format";
import s from "./evaluate.module.css";

/**
 * Withdraws a Premium order after a confirmation that states the refund: in full before G1
 * is signed, half after, nothing to refund when it wasn't paid (then it reads "Cancel order").
 */
export function WithdrawOrder({
  slug,
  orderId,
  terms,
  priceCents,
  currency,
}: {
  slug: string;
  orderId: string;
  terms: WithdrawalTerms;
  priceCents: number;
  currency: string;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const cancel = terms.kind === "cancel";
  const refund = terms.kind === "refund" ? moneyExact(terms.refundCents / 100, currency) : null;

  const confirm = () =>
    start(async () => {
      setError(null);
      const result = await withdrawOrderAction(slug, orderId, { expectedRefundCents: terms.kind === "refund" ? terms.refundCents : 0 });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setOpen(false);
    });

  return (
    <>
      <Button variant={cancel ? "ghost" : "secondary"} onClick={() => setOpen(true)}>
        {cancel ? "Cancel order" : "Withdraw"}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={cancel ? "Cancel this order?" : "Withdraw this evaluation?"}>
        <div className={s.dialogText}>
          {terms.kind === "cancel" ? (
            <p>Nothing has been charged. The order closes and its payment page stops working.</p>
          ) : terms.share === "full" ? (
            <p>
              The review stops and you get a full refund: <b className="num">{refund}</b>, plus any VAT you paid, back to your card in
              5 to 10 business days.
            </p>
          ) : (
            <p>
              The first review gate is already signed, so you get half the price back: <b className="num">{refund}</b> of{" "}
              <span className="num">{moneyExact(priceCents / 100, currency)}</span>, plus the VAT on it, to your card in 5 to 10
              business days. The review stops.
            </p>
          )}
          <p className={s.small}>This can’t be undone. To be evaluated later, you place a new order.</p>
          {error ? <Alert tone="error">{error}</Alert> : null}
          <div className={s.dialogActions}>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={pending}>
              {cancel ? "Keep the order" : "Keep the review going"}
            </Button>
            <Button variant="danger" onClick={confirm} disabled={pending} aria-busy={pending}>
              {pending ? "Working…" : cancel ? "Cancel order" : `Withdraw and refund ${refund}`}
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
