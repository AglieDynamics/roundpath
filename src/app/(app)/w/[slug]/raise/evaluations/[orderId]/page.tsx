import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { AutoRefresh } from "@/components/evaluate/AutoRefresh";
import s from "@/components/evaluate/evaluate.module.css";
import { OrderTimeline } from "@/components/evaluate/OrderTimeline";
import { RetryDraftButton } from "@/components/evaluate/RetryDraftButton";
import { ScorecardView } from "@/components/evaluate/ScorecardView";
import { ButtonLink } from "@/components/ui/Button";
import { PageHeader, Stack } from "@/components/ui/Layout";
import { ReadOnlyBanner } from "@/components/ui/SoftWall";
import { Alert, PageSkeleton } from "@/components/ui/States";
import ui from "@/components/ui/ui.module.css";
import { isOrderFileRole, ORDER_FILE_ROLE_LABEL } from "@/lib/evaluate/material";
import { evaluationViewFor, firstDraftAt, getOrder, orderMaterial } from "@/lib/evaluate/orders";
import { AI_DRAFT_TARGET_MINUTES, TIER_LABEL } from "@/lib/evaluate/tiers";
import { date, fileSize } from "@/lib/format";
import { hasRole, requireWorkspace } from "@/lib/session";

export const metadata: Metadata = { title: "Evaluation" };

/** "Try again" starts the draft right after its response. */
export const maxDuration = 300;

const RELEASED = new Set(["released", "shared"]);
const IN_REVIEW = new Set(["ai_draft", "in_review", "questions"]);

async function OrderDetail({ params }: { params: Promise<{ slug: string; orderId: string }> }) {
  const { slug, orderId } = await params;
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "founder" || !z.uuid().safeParse(orderId).success) notFound();
  const order = await getOrder(ctx.workspace.id, orderId);
  if (!order) notFound();

  const released = RELEASED.has(order.state);
  const [material, draftedAt, view] = await Promise.all([
    orderMaterial(order.id, ctx.workspace.id),
    firstDraftAt(order.id),
    released ? evaluationViewFor(order.id) : null,
  ]);
  const canAct = hasRole(ctx, "member") && ctx.access.mode !== "read_only";
  const memoHref = `/w/${slug}/raise/evaluations/${order.id}/memo`;

  return (
    <Stack>
      <PageHeader
        title={order.companyName}
        description={`${TIER_LABEL[order.tier]} evaluation, ordered ${date(order.createdAt)}.`}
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
      <ReadOnlyBanner ctx={ctx} feature="evaluate_pro_monthly" />
      <OrderTimeline order={order} draftedAt={draftedAt} />

      {order.state === "ordered" ? (
        <Alert title="Claude is reading your material">
          It reads every page, builds the claims register with page citations, then scores the round. This usually takes
          under {AI_DRAFT_TARGET_MINUTES} minutes; you can leave this page and we’ll email you when it’s ready.
          <AutoRefresh />
        </Alert>
      ) : null}

      {order.state === "failed" ? (
        <Alert tone="error" title="The AI draft didn’t finish">
          <p>{order.failureReason ?? "Something went wrong while reading the material."}</p>
          {canAct && order.tier !== "premium" ? (
            <div className={s.memoActions}>
              <RetryDraftButton slug={slug} orderId={order.id} />
            </div>
          ) : null}
        </Alert>
      ) : null}

      {IN_REVIEW.has(order.state) ? (
        <Alert title="With the review team">
          The AI draft is done. Named reviewers check it through six signed gates before it is released to you.
        </Alert>
      ) : null}

      {order.state === "withdrawn" ? <Alert tone="warn">This order was withdrawn.</Alert> : null}

      {view ? <ScorecardView view={view} linkCitations /> : null}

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

export default function OrderPage({ params }: PageProps<"/w/[slug]/raise/evaluations/[orderId]">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={4} />}>
      <OrderDetail params={params} />
    </Suspense>
  );
}
