import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { ScorecardView } from "@/components/evaluate/ScorecardView";
import { AskFounderForm } from "@/components/review/AskFounderForm";
import { GateTimeline } from "@/components/review/GateTimeline";
import { MaterialList } from "@/components/review/MaterialList";
import { OpenGatePanel } from "@/components/review/OpenGatePanel";
import { OrderThread } from "@/components/review/OrderThread";
import { OverridesList } from "@/components/review/OverridesList";
import r from "@/components/review/review.module.css";
import { SlaPill } from "@/components/review/SlaPill";
import { ButtonLink } from "@/components/ui/Button";
import { PageHeader, Pill, Stack } from "@/components/ui/Layout";
import { Alert, PageSkeleton } from "@/components/ui/States";
import { RECOMMENDATION_LABEL } from "@/lib/evaluate/engine";
import { evaluationViewFor, orderMaterial } from "@/lib/evaluate/orders";
import { TIER_LABEL } from "@/lib/evaluate/tiers";
import { date, dateTime } from "@/lib/format";
import { requireStaff } from "@/lib/review/access";
import { consoleStateLabel, customerNoun, gateLabel, isInReview, isRecommendation, isWorkingState, nextGate, originLabel } from "@/lib/review/console";
import { getReviewOrder, hasOpenQuestion, loadGates, orderFilesById, orderOverrides, orderThread } from "@/lib/review/orders";
import { activeReviewers } from "@/lib/review/roster";
import { checkSign, effectivePromise, GATE_ORDER, openGate, slaStatus } from "@/lib/review/rules";
import { COMPANY_STAGE_LABEL } from "@/lib/taxonomy";

export const metadata: Metadata = { title: "Review order" };

async function Workbench({ params }: Pick<PageProps<"/review/orders/[id]">, "params">) {
  const { id } = await params;
  const staff = await requireStaff(`/review/orders/${id}`);
  if (!z.uuid().safeParse(id).success) notFound();
  const order = await getReviewOrder(staff, id);
  if (!order) notFound();

  const now = new Date();
  const inReview = isInReview(order.state);
  const [gates, material, thread, overrides, view, openQuestion, reviewers] = await Promise.all([
    loadGates(order.id),
    orderMaterial(order.id, order.workspaceId),
    orderThread(order),
    orderOverrides(order.id),
    evaluationViewFor(order.id, { signed: order.releasedAt !== null }),
    hasOpenQuestion(order.id),
    staff.isLead && inReview ? activeReviewers() : null,
  ]);
  const evidence = await orderFilesById(
    order.workspaceId,
    gates.flatMap((g) => g.evidenceFileIds),
  );
  const evidenceById = new Map(evidence.map((f) => [f.id, f]));

  const open = inReview ? openGate(gates) : null;
  const openRow = gates.find((g) => g.gate === open);
  const mine = open && openRow && isWorkingState(order.state) && openRow.assigneeId === staff.user.id ? openRow : null;
  const signCheck = mine
    ? checkSign({
        gate: mine.gate,
        userId: staff.user.id,
        gates,
        checklist: mine.checklist,
        hasOpenQuestion: openQuestion,
        recommendation: mine.recommendation,
        verdict: isRecommendation(mine.verdict) ? mine.verdict : null,
      })
    : null;
  const promise = effectivePromise(order.clock, now);
  const g5 = gates.find((g) => g.gate === "G5");
  const customer = customerNoun(order.customer);
  const origin = originLabel(order.customer);

  return (
    <Stack>
      <PageHeader
        title={order.companyName}
        description={`${origin ? `${origin} · ` : ""}${COMPANY_STAGE_LABEL[order.stage]} · ${TIER_LABEL[order.tier]} evaluation, ordered ${date(order.createdAt)}.`}
        actions={
          <ButtonLink href="/review" variant="secondary">
            Back to the queue
          </ButtonLink>
        }
      />
      <div className={r.statusBar}>
        <Pill tone={inReview ? "accent" : order.state === "withdrawn" ? "neutral" : "ok"}>{consoleStateLabel(order.state, order.customer)}</Pill>
        {inReview ? <SlaPill status={slaStatus(order.clock, now)} /> : null}
        {order.rereviewOfOrderId ? <Pill tone="accent">Re-review</Pill> : null}
        {promise && order.state !== "withdrawn" ? (
          <span>
            Promised <b className="num">{dateTime(promise)}</b>
          </span>
        ) : null}
        {order.clock.clockPausedAt ? (
          <span>
            Clock paused since <b className="num">{dateTime(order.clock.clockPausedAt)}</b>
          </span>
        ) : null}
        {open ? (
          <span>
            Open gate <b>{gateLabel(open)}</b>
          </span>
        ) : null}
      </div>

      {order.state === "ai_draft" ? (
        <Alert title="Waiting for G1">
          {staff.isLead ? "Assign G1 to an analyst to start the review and its clock." : "A lead assigns G1 to start the review."}
        </Alert>
      ) : null}
      {order.state === "withdrawn" ? (
        <Alert tone="warn" title={order.withdrawnAt ? `Withdrawn ${dateTime(order.withdrawnAt)}` : "Withdrawn"}>
          {`The ${customer} withdrew this order, so the review has stopped. Everything here is read-only.`}
        </Alert>
      ) : null}
      {order.releasedAt ? (
        <Alert tone="ok" title={`Released ${dateTime(order.releasedAt)}`}>
          {g5 && isRecommendation(g5.verdict) ? `Verdict: ${RECOMMENDATION_LABEL[g5.verdict]}, signed by ${g5.signerName ?? "a former partner"}.` : "All six gates are signed."}
        </Alert>
      ) : null}
      {open && openRow && !mine && inReview && order.state !== "ai_draft" ? (
        <Alert title={`${gateLabel(open)} is open`}>
          {openRow.assigneeName ? `${openRow.assigneeName} holds it${openRow.dueAt ? `, due ${dateTime(openRow.dueAt)}` : ""}.` : "Nobody holds it yet. A lead assigns it."}
        </Alert>
      ) : null}

      <div className={r.workbench}>
        <div className={r.rail}>
          <section className={r.section} aria-labelledby="gates-title">
            <div className={r.sectionHead}>
              <h2 id="gates-title">Gates</h2>
              <span className={r.small}>Signed in order, G1 to G6</span>
            </div>
            <GateTimeline orderId={order.id} gates={gates} open={open} now={now} evidence={evidenceById} reviewers={reviewers} hideWorkFor={mine?.gate ?? null} />
          </section>
          <section className={r.section} aria-labelledby="material-title">
            <h2 id="material-title">Material</h2>
            <MaterialList material={material} />
          </section>
        </div>

        <div className={r.main}>
          {mine && signCheck ? (
            <OpenGatePanel
              orderId={order.id}
              row={mine}
              evidence={mine.evidenceFileIds.flatMap((fileId) => evidenceById.get(fileId) ?? [])}
              blocker={signCheck.ok ? null : signCheck.reason}
              next={nextGate(mine.gate)}
              targets={GATE_ORDER.slice(0, GATE_ORDER.indexOf(mine.gate) + 1)}
              dimensions={
                view?.detail?.dimensions.map((d) => ({
                  id: d.id,
                  name: d.name,
                  subScores: d.subScores.map((s) => ({ id: s.id, name: s.name, countedScore: s.countedScore })),
                })) ?? null
              }
              aiCall={view ? `${view.recommendationLabel} (grade ${view.grade})` : null}
              now={now}
              customer={customer}
            />
          ) : null}

          <section className={r.section} aria-labelledby="thread-title">
            <div className={r.sectionHead}>
              <h2 id="thread-title">{`Thread with the ${customer}`}</h2>
              {openQuestion ? <Pill tone="warn">Question waiting</Pill> : null}
            </div>
            <OrderThread messages={thread} customer={customer} />
            {mine ? <AskFounderForm orderId={order.id} gate={mine.gate} customer={customer} /> : null}
          </section>

          <section className={r.section} aria-labelledby="overrides-title">
            <h2 id="overrides-title">Score changes</h2>
            <OverridesList overrides={overrides} />
          </section>

          <section className={r.section} aria-labelledby="draft-title">
            <div className={r.sectionHead}>
              <h2 id="draft-title">{order.releasedAt ? "Released scorecard" : "AI draft"}</h2>
              {view ? (
                <span className={`${r.small} num`}>
                  Version {view.version}, {dateTime(view.createdAt)}
                </span>
              ) : null}
            </div>
            {view ? <ScorecardView view={view} /> : <p className={r.muted}>The AI draft isn’t ready yet.</p>}
          </section>
        </div>
      </div>
    </Stack>
  );
}

export default function ReviewOrderPage({ params }: PageProps<"/review/orders/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={5} />}>
      <Workbench params={params} />
    </Suspense>
  );
}
