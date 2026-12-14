import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { z } from "zod";
import { AutoRefresh } from "@/components/evaluate/AutoRefresh";
import { CompletePayment } from "@/components/evaluate/CompletePayment";
import s from "@/components/evaluate/evaluate.module.css";
import { draftOrderSteps, OrderTimeline } from "@/components/evaluate/OrderTimeline";
import { OrderThread } from "@/components/evaluate/OrderThread";
import { RereviewPanel } from "@/components/evaluate/RereviewPanel";
import { RetryDraftButton } from "@/components/evaluate/RetryDraftButton";
import { ReviewProgress } from "@/components/evaluate/ReviewProgress";
import { ScorecardView } from "@/components/evaluate/ScorecardView";
import { SharedLinks } from "@/components/evaluate/SharedLinks";
import { ShareReport } from "@/components/evaluate/ShareReport";
import { WithdrawOrder } from "@/components/evaluate/WithdrawOrder";
import { ButtonLink } from "@/components/ui/Button";
import { PageHeader, Stack } from "@/components/ui/Layout";
import { ReadOnlyBanner } from "@/components/ui/SoftWall";
import { Alert, PageSkeleton } from "@/components/ui/States";
import ui from "@/components/ui/ui.module.css";
import { paymentsReady } from "@/lib/billing/stripe";
import { canView } from "@/lib/entitlements";
import { isOrderFileRole, ORDER_FILE_ROLE_LABEL } from "@/lib/evaluate/material";
import { evaluationViewFor, firstDraftAt, getOrder, orderMaterial, type OrderRow } from "@/lib/evaluate/orders";
import { awaitingPayment, founderGates, premiumSteps, promiseText, withdrawalTerms } from "@/lib/evaluate/premium";
import { gateRows, isG1Signed, loadReleasedReview, loadThread, questionCounts, rereviewFor } from "@/lib/evaluate/premium-orders";
import { listShares, shareCandidates } from "@/lib/evaluate/shared-reports";
import { AI_DRAFT_TARGET_MINUTES, TIER_LABEL } from "@/lib/evaluate/tiers";
import { env } from "@/lib/env";
import { date, fileSize, moneyExact } from "@/lib/format";
import { absoluteUrl } from "@/lib/http";
import { canWithdraw, checkRereview, effectivePromise, LATE_REFUND_SHARE, slaStatus } from "@/lib/review/rules";
import { hasRole, requireWorkspace, type WorkspaceContext } from "@/lib/session";

export const metadata: Metadata = { title: "Evaluation" };

/** "Try again" starts the draft right after its response. */
export const maxDuration = 300;

const RELEASED = new Set(["released", "shared"]);
const IN_REVIEW = new Set(["ai_draft", "in_review", "questions"]);

type PaymentReturn = "success" | "canceled" | "unavailable" | null;

function paymentReturn(value: string | string[] | undefined): PaymentReturn {
  return value === "success" || value === "canceled" || value === "unavailable" ? value : null;
}

async function OrderDetail({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; orderId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ slug, orderId }, query] = await Promise.all([params, searchParams]);
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "founder" || !z.uuid().safeParse(orderId).success) notFound();
  const order = await getOrder(ctx.workspace.id, orderId);
  if (!order) notFound();

  const premium = order.tier === "premium";
  const released = RELEASED.has(order.state);
  const [material, draftedAt, view, review] = await Promise.all([
    orderMaterial(order.id, ctx.workspace.id),
    firstDraftAt(order.id),
    released ? evaluationViewFor(order.id, { signed: premium }) : null,
    premium && released ? loadReleasedReview(order) : null,
  ]);
  const memoHref = `/w/${slug}/raise/evaluations/${order.id}/memo`;
  const description = premium
    ? `Premium evaluation, ordered ${date(order.createdAt)}${order.rereviewOfOrderId ? ", free re-review" : `, ${moneyExact(order.priceCents / 100, order.currency)}`}.`
    : `${TIER_LABEL[order.tier]} evaluation, ordered ${date(order.createdAt)}.`;

  return (
    <Stack>
      <PageHeader
        title={order.companyName}
        description={description}
        actions={
          <>
            {view?.detail ? (
              <a className={`${ui.btn} ${ui.secondary}`} href={memoHref} download>
                Download memo
              </a>
            ) : null}
            <ButtonLink href={`/w/${slug}/raise/evaluations`} variant="secondary">
              All evaluations
            </ButtonLink>
          </>
        }
      />
      {premium ? (
        <PremiumOrder ctx={ctx} order={order} draftedAt={draftedAt} payment={paymentReturn(query.payment)}>
          {view ? <ScorecardView view={view} review={review ?? undefined} linkCitations /> : null}
        </PremiumOrder>
      ) : (
        <DraftOrder ctx={ctx} order={order} draftedAt={draftedAt}>
          {view ? <ScorecardView view={view} linkCitations /> : null}
        </DraftOrder>
      )}

      <section className={s.section} aria-labelledby="material-title">
        <h2 id="material-title">Material</h2>
        {material.length === 0 ? (
          <p className={s.muted}>No files are attached to this order.</p>
        ) : (
          <ul className={s.list}>
            {material.map((f) => (
              <li key={f.fileId}>
                <span>
                  <a href={`/api/files/${f.fileId}`} target="_blank" rel="noopener">
                    {f.fileName}
                  </a>{" "}
                  <span className={`${s.small} num`}>
                    · {isOrderFileRole(f.role) ? ORDER_FILE_ROLE_LABEL[f.role] : f.role} · {fileSize(f.sizeBytes)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Stack>
  );
}

const draftingAlert = (
  <Alert title="Claude is reading your material">
    It reads every page, builds the claims register with page citations, then scores the round. This usually takes under{" "}
    {AI_DRAFT_TARGET_MINUTES} minutes; you can leave this page and we’ll email you when it’s ready.
    <AutoRefresh />
  </Alert>
);

/** Snapshot and Pro: the AI draft, then the released scorecard. */
function DraftOrder({ ctx, order, draftedAt, children }: { ctx: WorkspaceContext; order: OrderRow; draftedAt: Date | null; children: ReactNode }) {
  const canAct = hasRole(ctx, "member") && ctx.access.mode !== "read_only";
  return (
    <>
      <ReadOnlyBanner ctx={ctx} feature="evaluate_pro_monthly" />
      <OrderTimeline steps={draftOrderSteps(order, draftedAt)} />
      {order.state === "ordered" ? draftingAlert : null}
      {order.state === "failed" ? (
        <Alert tone="error" title="The AI draft didn’t finish">
          <p>{order.failureReason ?? "Something went wrong while reading the material."}</p>
          {canAct ? (
            <div className={s.memoActions}>
              <RetryDraftButton slug={ctx.workspace.slug} orderId={order.id} />
            </div>
          ) : null}
        </Alert>
      ) : null}
      {order.state === "withdrawn" ? <Alert tone="warn">This order was withdrawn.</Alert> : null}
      {children}
    </>
  );
}

/**
 * Premium: payment, the AI draft, the six signed gates with the delivery promise, the
 * question thread, then the signed report, sharing and the free re-review. Premium is paid
 * per order outside the plan, so members act on it in a read-only workspace too.
 */
async function PremiumOrder({
  ctx,
  order,
  draftedAt,
  payment,
  children,
}: {
  ctx: WorkspaceContext;
  order: OrderRow;
  draftedAt: Date | null;
  payment: PaymentReturn;
  children: ReactNode;
}) {
  const slug = ctx.workspace.slug;
  const workspaceId = ctx.workspace.id;
  const released = RELEASED.has(order.state) && order.releasedAt !== null;
  const canAct = hasRole(ctx, "member");
  const canManage = canAct && (hasRole(ctx, "owner") || order.orderedBy === ctx.user.id);
  const canPickInvestors = canView(ctx.access, "raise_crm");

  const [gates, thread, shares, candidates, rereview] = await Promise.all([
    gateRows(order.id),
    loadThread(order.id, workspaceId),
    released ? listShares(order.id, workspaceId) : [],
    released && canAct && canPickInvestors ? shareCandidates(workspaceId) : [],
    released ? rereviewFor(order.id, workspaceId) : null,
  ]);
  const now = new Date();
  const unpaid = awaitingPayment(order);
  // Paid (or a free re-review) and not yet released, withdrawn or failed.
  const underWay = IN_REVIEW.has(order.state) || (order.state === "ordered" && !unpaid);
  const clock = { promisedAt: order.promisedAt, pausedMs: order.pausedMs, clockPausedAt: order.clockPausedAt };
  const promise = underWay ? effectivePromise(clock, now) : null;
  const gateViews = founderGates(gates);
  const questions = questionCounts(thread);
  const liveShares = shares.filter((sh) => sh.revokedAt === null);
  const sharedWith = new Set(liveShares.map((sh) => sh.raiseInvestorId));
  const money = (cents: number) => moneyExact(cents / 100, order.currency);

  const steps = premiumSteps({
    state: order.state,
    paidAt: order.paidAt,
    priceCents: order.priceCents,
    createdAt: order.createdAt,
    releasedAt: order.releasedAt,
    withdrawnAt: order.withdrawnAt,
    isRereview: order.rereviewOfOrderId !== null,
    draftedAt,
    questions,
    openGate: gateViews.find((g) => g.status === "open" || g.status === "sent_back") ?? null,
    promise,
    activeShares: liveShares.length,
  });

  return (
    <>
      <OrderTimeline steps={steps} />

      {unpaid ? (
        payment === "success" ? (
          <Alert tone="ok" title="Payment received">
            We’re confirming it with your bank. The AI draft starts as soon as it’s confirmed.
            <AutoRefresh message="This page checks for the confirmation every 15 seconds." />
          </Alert>
        ) : (
          <Alert tone={payment === "unavailable" ? "warn" : "info"} title="Complete your payment to start">
            <p>
              {payment === "canceled"
                ? "The payment was cancelled and nothing was charged. Your order and files are saved."
                : payment === "unavailable"
                  ? "We couldn’t open the payment page. Your order and files are saved: try again."
                  : "Your order and files are saved."}{" "}
              Pay {money(order.priceCents)} plus VAT where it applies. The AI draft starts once the payment is confirmed, and the
              delivery promise counts from then.
            </p>
            <div className={s.memoActions}>
              {paymentsReady() ? (
                canAct ? (
                  <CompletePayment slug={slug} orderId={order.id} label="Complete payment" />
                ) : null
              ) : (
                <span className={s.small}>Card payments aren’t set up yet, so this order can’t be paid right now.</span>
              )}
              {canManage ? <WithdrawOrder slug={slug} orderId={order.id} terms={{ kind: "cancel" }} priceCents={order.priceCents} currency={order.currency} /> : null}
            </div>
          </Alert>
        )
      ) : null}

      {order.state === "ordered" && !unpaid ? draftingAlert : null}

      {order.state === "questions" ? (
        <Alert tone="warn" title="A reviewer needs something from you">
          The review is paused until you answer below. The delivery date moves out by however long that takes.
        </Alert>
      ) : null}

      {order.state === "failed" ? (
        <Alert tone="error" title="The AI draft didn’t finish">
          <p>{order.failureReason ?? "Something went wrong while reading the material."}</p>
          <p>Contact support and the RoundPath review team restarts it with the same files.</p>
        </Alert>
      ) : null}

      {order.state === "withdrawn" ? (
        <Alert tone="warn" title={order.paidAt ? "Withdrawn" : "Order cancelled"}>
          {order.refundCents > 0
            ? `Withdrawn on ${date(order.withdrawnAt)}. ${money(order.refundCents)} plus any VAT on it is refunded to the card that paid; it arrives in 5 to 10 business days.`
            : "Cancelled before payment. Nothing was charged."}
        </Alert>
      ) : null}

      {released && order.refundCents > 0 ? (
        <Alert tone="ok" title="Released after the promised date">
          {`${Math.round(LATE_REFUND_SHARE * 100)}% of the price, ${money(order.refundCents)} plus the VAT on it, is refunded to your card automatically.`}
        </Alert>
      ) : null}

      {underWay ? (
        <ReviewProgress gates={gateViews} promise={promise} sla={slaStatus(clock, now)} promiseRule={promiseText(order.stage)} />
      ) : null}

      {canWithdraw(order.state) && !unpaid && canManage ? (
        <section className={s.section} aria-labelledby="withdraw-title">
          <h2 id="withdraw-title">Changed your mind?</h2>
          <p className={s.muted}>
            You can withdraw until the report is released: a full refund before the first gate (G1) is signed, half after.
          </p>
          <div className={s.memoActions}>
            <WithdrawOrder
              slug={slug}
              orderId={order.id}
              terms={withdrawalTerms(order, isG1Signed(gates))}
              priceCents={order.priceCents}
              currency={order.currency}
            />
          </div>
        </section>
      ) : null}

      {thread.length > 0 || IN_REVIEW.has(order.state) ? (
        <OrderThread slug={slug} orderId={order.id} messages={thread} openQuestions={questions.open} canAnswer={canAct && order.state === "questions"} />
      ) : null}

      {children}

      {released && order.releasedAt ? (
        <>
          <section className={s.section} aria-labelledby="share-title">
            <h2 id="share-title">Share with investors</h2>
            <p className={s.muted}>
              Only the investors you choose see this report. Each gets a tracked link, and its verification page shows the report was
              signed by the reviewers and not edited since.
            </p>
            {canAct ? (
              <ShareReport
                slug={slug}
                orderId={order.id}
                candidates={candidates.map((c) => ({ ...c, hasLink: sharedWith.has(c.id) }))}
                canPickInvestors={canPickInvestors}
              />
            ) : null}
            <SharedLinks
              slug={slug}
              canManage={canAct}
              links={shares.map((sh) => ({ ...sh, url: absoluteUrl(`/r/${sh.slug}`, env.APP_URL) }))}
            />
          </section>
          <RereviewPanel
            slug={slug}
            orderId={order.id}
            releasedAt={order.releasedAt}
            check={checkRereview({ releasedAt: order.releasedAt, now, isRereview: order.rereviewOfOrderId !== null, alreadyRequested: rereview !== null })}
            existingId={rereview?.id ?? null}
            rereviewOfId={order.rereviewOfOrderId}
            canOrder={canAct && ctx.access.mode !== "read_only"}
          />
        </>
      ) : null}
    </>
  );
}

export default function OrderPage({ params, searchParams }: PageProps<"/w/[slug]/raise/evaluations/[orderId]">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={4} />}>
      <OrderDetail params={params} searchParams={searchParams} />
    </Suspense>
  );
}
