import { AutoRefresh } from "@/components/evaluate/AutoRefresh";
import { CompletePayment, type PayAction } from "@/components/evaluate/CompletePayment";
import ev from "@/components/evaluate/evaluate.module.css";
import type { AnswerActions } from "@/components/evaluate/AnswerForm";
import { OrderThread } from "@/components/evaluate/OrderThread";
import { OrderTimeline } from "@/components/evaluate/OrderTimeline";
import { ReviewProgress } from "@/components/evaluate/ReviewProgress";
import { ScorecardView } from "@/components/evaluate/ScorecardView";
import { WithdrawOrder, type WithdrawAction } from "@/components/evaluate/WithdrawOrder";
import { Button } from "@/components/ui/Button";
import { Pill, Stack, type Tone } from "@/components/ui/Layout";
import { Alert } from "@/components/ui/States";
import type { OrderRow } from "@/lib/evaluate/orders";
import { applicationReviewSteps, founderGates, premiumPriceCents, promiseText, withdrawalTerms } from "@/lib/evaluate/premium";
import { isG1Signed, questionCounts } from "@/lib/evaluate/premium-orders";
import { REVIEW_PAYMENTS_NOT_READY, type OrderState } from "@/lib/evaluate/tiers";
import { date, dateTime, moneyExact } from "@/lib/format";
import type { ApplicationReview } from "@/lib/intake/review-request";
import { REVIEW_UNDER_WAY, type ReviewRequestCheck } from "@/lib/intake/review-rules";
import { canWithdraw, effectivePromise, LATE_REFUND_SHARE, promiseBusinessDays, slaStatus } from "@/lib/review/rules";
import type { CompanyStage } from "@/lib/taxonomy";
import s from "./triage.module.css";

/**
 * The human review an investor can buy on a scored application: RoundPath reviewers check the
 * AI scorecard and sign it through six gates. The side card offers it and follows payment;
 * the section below the application follows the review once paid, holds the thread with the
 * reviewers, and ends with the signed scorecard.
 */

export type ReviewPayment = "success" | "canceled" | null;

const STATE: Record<OrderState, { label: string; tone: Tone }> = {
  ordered: { label: "Paid, preparing the draft", tone: "accent" },
  ai_draft: { label: "Waiting for a reviewer", tone: "accent" },
  in_review: { label: "In review", tone: "accent" },
  questions: { label: "A reviewer has a question", tone: "warn" },
  released: { label: "Reviewed by RoundPath", tone: "ok" },
  shared: { label: "Reviewed by RoundPath", tone: "ok" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
  failed: { label: "Couldn’t start", tone: "danger" },
};

const IN_REVIEW: ReadonlySet<OrderState> = new Set(["ai_draft", "in_review", "questions"]);
const money = (cents: number, currency: string) => moneyExact(cents / 100, currency);

/** When the last review was withdrawn and what came back, or that it was cancelled before payment. */
function withdrawnSummary(order: OrderRow): string {
  if (!order.paidAt) return `The last review was cancelled ${date(order.withdrawnAt)}, before payment.`;
  const refund = order.refundCents > 0 ? `, with ${money(order.refundCents, order.currency)} refunded` : "";
  return `The last review was withdrawn ${date(order.withdrawnAt)}${refund}.`;
}

type CardProps = {
  stage: CompanyStage;
  review: ApplicationReview | null;
  check: ReviewRequestCheck<OrderRow>;
  payment: ReviewPayment;
  paymentsReady: boolean;
  /** Why the member can't order or pay (viewer, read-only workspace), or null when they can. */
  orderLocked: string | null;
  canManage: boolean;
  pay: PayAction;
  withdraw: WithdrawAction;
};

/** The side card: what a review costs and the button to buy it, payment, then where the review is. */
export function HumanReviewCard({ stage, review, check, payment, paymentsReady, orderLocked, canManage, pay, withdraw }: CardProps) {
  const order = review?.order ?? null;

  if (check.ok && check.next === "resume") {
    const unpaid = check.order;
    if (payment === "success") {
      return (
        <Alert tone="ok" title="Payment received">
          We’re confirming it with your bank. The review starts as soon as it’s confirmed.
          <AutoRefresh message="This page checks for the confirmation every 15 seconds." />
        </Alert>
      );
    }
    return (
      <Stack tight>
        <p>
          {payment === "canceled" ? "The payment was cancelled and nothing was charged." : `Ordered ${date(unpaid.createdAt)}, waiting for payment.`}{" "}
          Pay <span className="num">{money(unpaid.priceCents, unpaid.currency)}</span> plus VAT where it applies. The review starts
          once the payment is confirmed, and the delivery promise counts from then.
        </p>
        <div className={ev.memoActions}>
          {paymentsReady && !orderLocked ? <CompletePayment label="Complete payment" pay={pay} /> : null}
          {canManage ? <WithdrawOrder terms={{ kind: "cancel" }} priceCents={unpaid.priceCents} currency={unpaid.currency} withdraw={withdraw} /> : null}
        </div>
        {paymentsReady ? (orderLocked ? <p className={s.muted}>{orderLocked}</p> : null) : <p className={s.muted}>{REVIEW_PAYMENTS_NOT_READY}</p>}
      </Stack>
    );
  }

  if (check.ok) {
    const price = premiumPriceCents(stage);
    return (
      <Stack tight>
        <p>
          Named RoundPath reviewers check the scorecard against the deck and sign it through six review gates, within{" "}
          {promiseBusinessDays(stage)} business days of payment.
        </p>
        <p className={s.muted}>
          <span className="num">{money(price, "EUR")}</span> for this stage, plus VAT where it applies, paid by card. Withdraw for a full
          refund before the first gate is signed, half after; {Math.round(LATE_REFUND_SHARE * 100)}% back if it’s late.
        </p>
        {order?.state === "withdrawn" ? <p className={s.muted}>{withdrawnSummary(order)}</p> : null}
        {!paymentsReady ? (
          <>
            <div>
              <Button disabled aria-describedby="review-payments">
                Request a human review
              </Button>
            </div>
            <p id="review-payments" className={s.muted}>
              {REVIEW_PAYMENTS_NOT_READY}
            </p>
          </>
        ) : orderLocked ? (
          <p className={s.muted}>{orderLocked}</p>
        ) : (
          <div>
            <CompletePayment label="Request a human review" pay={pay} />
          </div>
        )}
      </Stack>
    );
  }

  if (!order) return <p className={s.muted}>{check.reason}</p>;
  const state = STATE[order.state];
  if (order.state === "withdrawn") {
    // Withdrawn, and a new review can't be ordered yet: say what happened and why not.
    return (
      <Stack tight>
        <p>
          <Pill tone={state.tone}>{state.label}</Pill>
        </p>
        <p className={s.muted}>
          {withdrawnSummary(order)}
          {order.refundReason ? ` ${order.refundReason}` : ""}
        </p>
        <p className={s.muted}>{check.reason}</p>
        {order.paidAt ? (
          <p>
            <a href="#human-review">See the withdrawn review</a>
          </p>
        ) : null}
      </Stack>
    );
  }
  return (
    <Stack tight>
      <p>
        <Pill tone={state.tone}>{state.label}</Pill>
      </p>
      <p className={s.muted}>
        {order.releasedAt
          ? `Signed through six gates, released ${dateTime(order.releasedAt)}.`
          : order.state === "failed"
            ? check.reason
            : `Paid ${dateTime(order.paidAt)}, due by ${dateTime(effectivePromise(order, new Date()))}.`}
      </p>
      <p>
        <a href="#human-review">{order.releasedAt ? "Read the signed scorecard" : "Follow the review"}</a>
      </p>
    </Stack>
  );
}

type SectionProps = {
  review: ApplicationReview;
  canAct: boolean;
  canManage: boolean;
  withdraw: WithdrawAction;
  answerActions: AnswerActions;
};

/**
 * The paid review: its steps, the six gates by role and the delivery promise while it runs,
 * the thread with the reviewers, withdrawal, and once released the signed scorecard with the
 * reviewers' signatures, the partner's recommendation and every score change.
 */
export function HumanReviewSection({ review, canAct, canManage, withdraw, answerActions }: SectionProps) {
  const { order, gates, thread, draftedAt, signed } = review;
  const now = new Date();
  const underWay = REVIEW_UNDER_WAY.has(order.state);
  const clock = { promisedAt: order.promisedAt, pausedMs: order.pausedMs, clockPausedAt: order.clockPausedAt };
  const promise = underWay ? effectivePromise(clock, now) : null;
  const gateViews = founderGates(gates);
  const questions = questionCounts(thread);
  const steps = applicationReviewSteps({
    state: order.state,
    paidAt: order.paidAt,
    priceCents: order.priceCents,
    createdAt: order.createdAt,
    releasedAt: order.releasedAt,
    withdrawnAt: order.withdrawnAt,
    draftedAt,
    questions,
    openGate: gateViews.find((g) => g.status === "open" || g.status === "sent_back") ?? null,
    promise,
  });

  return (
    <section id="human-review" className={s.review} aria-labelledby="human-review-title">
      <div className={ev.sectionHead}>
        <h2 id="human-review-title">{signed ? "Reviewed by RoundPath" : "Human review"}</h2>
        <Pill tone={STATE[order.state].tone}>{STATE[order.state].label}</Pill>
      </div>
      <OrderTimeline steps={steps} />

      {order.state === "ordered" ? (
        <Alert title="Preparing the draft for the reviewers">
          Claude reads the deck again and drafts the scorecard the reviewers start from. A lead then assigns the first gate.
          <AutoRefresh />
        </Alert>
      ) : null}
      {order.state === "questions" ? (
        <Alert tone="warn" title="A reviewer needs something from you">
          The review is paused until you answer below. The delivery date moves out by however long that takes.
        </Alert>
      ) : null}
      {order.state === "failed" ? (
        <Alert tone="error" title="The review couldn’t start">
          <p>{order.failureReason ?? "Something went wrong while reading the deck."}</p>
          <p>Contact support and the RoundPath review team restarts it with the same deck.</p>
        </Alert>
      ) : null}
      {order.state === "withdrawn" ? (
        <Alert tone="warn" title="Withdrawn">
          {order.refundCents > 0
            ? `Withdrawn on ${date(order.withdrawnAt)}. ${money(order.refundCents, order.currency)} plus any VAT on it is refunded to the card that paid; it arrives in 5 to 10 business days.`
            : `Withdrawn on ${date(order.withdrawnAt)}.`}
        </Alert>
      ) : null}
      {signed && order.refundCents > 0 ? (
        <Alert tone="ok" title="Released after the promised date">
          {`${Math.round(LATE_REFUND_SHARE * 100)}% of the price, ${money(order.refundCents, order.currency)} plus the VAT on it, is refunded to your card automatically.`}
        </Alert>
      ) : null}

      {underWay ? <ReviewProgress gates={gateViews} promise={promise} sla={slaStatus(clock, now)} promiseRule={promiseText(order.stage)} /> : null}

      {canWithdraw(order.state) && canManage ? (
        <section className={ev.section} aria-labelledby="withdraw-review-title">
          <h2 id="withdraw-review-title">Changed your mind?</h2>
          <p className={ev.muted}>
            You can withdraw until the review is released: a full refund before the first gate (G1) is signed, half after.
          </p>
          <div className={ev.memoActions}>
            <WithdrawOrder
              terms={withdrawalTerms(order, isG1Signed(gates))}
              priceCents={order.priceCents}
              currency={order.currency}
              withdraw={withdraw}
            />
          </div>
        </section>
      ) : null}

      {thread.length > 0 || IN_REVIEW.has(order.state) ? (
        <OrderThread messages={thread} openQuestions={questions.open} canAnswer={canAct && order.state === "questions"} actions={answerActions} />
      ) : null}

      {signed ? <ScorecardView view={signed.view} review={signed.review} linkCitations /> : null}
    </section>
  );
}
