import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { ScorecardView } from "@/components/evaluate/ScorecardView";
import { FitBreakdownView } from "@/components/intake/triage/FitBreakdownView";
import { FounderLinkOff } from "@/components/intake/triage/FounderLinkOff";
import { HumanReviewCard, HumanReviewSection, type ReviewPayment } from "@/components/intake/triage/HumanReview";
import { ScoringPill } from "@/components/intake/triage/Score";
import { TriageActions } from "@/components/intake/triage/TriageActions";
import { ValidationList } from "@/components/intake/triage/ValidationList";
import s from "@/components/intake/triage/triage.module.css";
import { Card, PageHeader, Pill, Stack, type Tone } from "@/components/ui/Layout";
import { ReadOnlyBanner, SoftWall } from "@/components/ui/SoftWall";
import { PageSkeleton } from "@/components/ui/States";
import { paymentsReady } from "@/lib/billing/stripe";
import { canUse, canView } from "@/lib/entitlements";
import { evaluationViewFor, type OrderRow } from "@/lib/evaluate/orders";
import { date, dateTime, fileSize, integer, money } from "@/lib/format";
import { loadApplicationDetail } from "@/lib/intake/applications";
import { BASE_FIELDS } from "@/lib/intake/fields";
import { readFitBreakdown } from "@/lib/intake/fit-score";
import { founderScorecardLink, type FounderLink } from "@/lib/intake/founder-scorecard";
import { loadPitchForm } from "@/lib/intake/forms";
import { loadApplicationReview, type ApplicationReview } from "@/lib/intake/review-request";
import { checkReviewRequest } from "@/lib/intake/review-rules";
import { APPLICATION_STATUS_LABEL, moreInfoTemplate, passReplyTemplate } from "@/lib/intake/triage-rules";
import { hasRole, requireWorkspace, type WorkspaceContext } from "@/lib/session";
import { COMPANY_STAGE_LABEL } from "@/lib/taxonomy";
import {
  answerReviewQuestionsAction,
  beginReviewAnswerUploadAction,
  finishReviewAnswerUploadAction,
  requestReviewAction,
  turnOffFounderLinkAction,
  withdrawReviewAction,
} from "./actions";

export const metadata: Metadata = { title: "Application" };

/** The scorecard order's state as a pill, and what it means while there is no scorecard to read. */
const ORDER_STATE: Record<OrderRow["state"], { label: string; tone: Tone; detail: string }> = {
  ordered: { label: "Drafting", tone: "accent", detail: "The scorecard is being drafted and is usually ready within ten minutes." },
  ai_draft: { label: "Draft ready", tone: "accent", detail: "The draft is done and is released here shortly." },
  in_review: { label: "In review", tone: "accent", detail: "Reviewers are checking the scorecard before it is released." },
  questions: { label: "Waiting on questions", tone: "warn", detail: "Reviewers have questions before they release the scorecard." },
  released: { label: "Released", tone: "ok", detail: "The scorecard is ready." },
  shared: { label: "Shared", tone: "ok", detail: "The scorecard is ready." },
  withdrawn: { label: "Withdrawn", tone: "neutral", detail: "The scorecard order was withdrawn, so there is no scorecard." },
  failed: { label: "Scoring failed", tone: "danger", detail: "The scorecard couldn’t be made. Use Score again to retry." },
};

/** Inbound scorecards are Evaluate Pro, released as soon as the AI draft is done. */
const SCORECARD_READY = new Set(["released", "shared"]);

const FIELD_LABEL = new Map<string, string>(BASE_FIELDS.map((f) => [f.key, f.label]));

function paymentReturn(value: string | string[] | undefined): ReviewPayment {
  return value === "success" || value === "canceled" ? value : null;
}

/** The person who requested the review, or a workspace owner, may withdraw it. */
function mayManageReview(ctx: WorkspaceContext, order: OrderRow): boolean {
  return hasRole(ctx, "member") && (hasRole(ctx, "owner") || order.orderedBy === ctx.user.id);
}

/** The paid review below the application, with the actions bound to it. */
function PaidReview({ ctx, slug, applicationId, review }: { ctx: WorkspaceContext; slug: string; applicationId: string; review: ApplicationReview }) {
  return (
    <HumanReviewSection
      review={review}
      canAct={hasRole(ctx, "member")}
      canManage={mayManageReview(ctx, review.order)}
      withdraw={withdrawReviewAction.bind(null, slug, applicationId)}
      answerActions={{
        answer: answerReviewQuestionsAction.bind(null, slug, applicationId),
        beginUpload: beginReviewAnswerUploadAction.bind(null, slug, applicationId),
        finishUpload: finishReviewAnswerUploadAction.bind(null, slug, applicationId),
      }}
    />
  );
}

/** What the scorecard card says about the founder's link: when it was sent, how often opened, or that it is off. */
function FounderLinkStatus({ link, current }: { link: FounderLink; current: boolean }) {
  if (link.revokedAt) return <p className={s.muted}>{`Shared with the founder ${date(link.createdAt)}; the link is turned off.`}</p>;
  const opened = `opened ${integer(link.views)} ${link.views === 1 ? "time" : "times"}`;
  return (
    <p className={s.muted}>
      {`Shared with the founder ${date(link.createdAt)}, ${opened}. They see the scorecard only`}
      {current ? "." : ", as it was then: rescoring doesn’t send them another."}
    </p>
  );
}

async function ApplicationDetail({ params, searchParams }: PageProps<"/w/[slug]/portfolio/applications/[id]">) {
  const [{ slug, id }, query] = await Promise.all([params, searchParams]);
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "investor" || !z.uuid().safeParse(id).success) notFound();
  const base = `/w/${slug}/portfolio/applications`;

  if (!canView(ctx.access, "portfolio")) {
    // A review the workspace paid for stays reachable on any plan: it was bought per order.
    const review = await loadApplicationReview(ctx.workspace.id, id);
    const paid = review?.order.paidAt ? review : null;
    return (
      <Stack>
        <PageHeader title={paid ? paid.order.companyName : "Application"} />
        <SoftWall
          ctx={ctx}
          feature="portfolio"
          title="Open applications with their checks and scores"
          description="Each application shows the founder’s answers, the submission checks, the fit breakdown and the deck."
          preview={
            <div className={s.preview}>
              <b>{ctx.workspace.name}</b>
              <p className={s.muted}>
                {paid
                  ? "Founder answers, deck, validation results and fit breakdown. The human review you paid for stays open below."
                  : "Founder answers, deck, validation results and fit breakdown."}
              </p>
            </div>
          }
        />
        {paid ? <PaidReview ctx={ctx} slug={slug} applicationId={id} review={paid} /> : null}
      </Stack>
    );
  }

  const [detail, form, review] = await Promise.all([
    loadApplicationDetail(ctx.workspace.id, id),
    loadPitchForm(ctx.workspace.id),
    loadApplicationReview(ctx.workspace.id, id),
  ]);
  if (!detail) notFound();
  const { application: app, deck, order, duplicateOf } = detail;
  const scorecardReady = order !== null && SCORECARD_READY.has(order.state);
  const [scorecard, founderLink] = await Promise.all([scorecardReady ? evaluationViewFor(order.id) : null, founderScorecardLink(app)]);
  const breakdown = readFitBreakdown(app.fitBreakdown);
  const questionLabel = new Map((form?.questions ?? []).map((q) => [q.id, q.label]));
  const answers = Object.entries(app.answers);
  const reply = { founderName: app.founderName, companyName: app.companyName, investorName: ctx.workspace.name, senderName: ctx.user.name };
  const canDecide = canUse(ctx.access, "portfolio") && hasRole(ctx, "member");
  const canAct = hasRole(ctx, "member");
  const reviewOrder = review?.order ?? null;
  const canManageReview = reviewOrder !== null && mayManageReview(ctx, reviewOrder);
  const reviewCheck = checkReviewRequest({
    scoringStatus: app.scoringStatus,
    scorecardState: order?.state ?? null,
    deckReady: deck !== null,
    latestReview: reviewOrder,
  });
  const orderLocked = !hasRole(ctx, "member")
    ? "Viewers can’t order reviews. Ask an owner for member access."
    : !canUse(ctx.access, "portfolio")
      ? "The workspace is read-only, so a review can’t be ordered."
      : null;

  return (
    <Stack>
      <Link href={base} className={s.back}>
        <span aria-hidden="true">←</span> Applications
      </Link>
      <PageHeader
        title={app.companyName}
        description={
          <span className={s.headline}>
            <Pill tone={app.status === "new" ? "accent" : "neutral"}>{APPLICATION_STATUS_LABEL[app.status]}</Pill>
            <ScoringPill status={app.scoringStatus} />
            {app.outOfThesis ? <Pill tone="warn">Out of thesis</Pill> : null}
            <a href={app.website} target="_blank" rel="noopener noreferrer">
              {app.domain}
            </a>
            <span>Applied {dateTime(app.submittedAt)}{app.channel === "api" ? " through the API" : ""}</span>
          </span>
        }
      />
      <ReadOnlyBanner ctx={ctx} feature="portfolio" />
      <TriageActions
        slug={slug}
        applicationId={app.id}
        status={app.status}
        scoringFailed={app.scoringStatus === "failed"}
        disabled={!canDecide}
        founderEmail={app.founderEmail}
        templates={{ pass: passReplyTemplate(reply), moreInfo: moreInfoTemplate(reply) }}
        dealHref={app.dealId ? `/w/${slug}/portfolio/deals/${app.dealId}` : null}
      />

      <div className={s.layout}>
        <Stack>
          <Card title="The founder’s answers">
            <Stack>
              <p>{app.oneLiner}</p>
              <dl className={s.facts}>
                <div>
                  <dt>Founder</dt>
                  <dd>
                    {app.founderName} · <a href={`mailto:${app.founderEmail}`}>{app.founderEmail}</a>
                  </dd>
                </div>
                <div>
                  <dt>Stage</dt>
                  <dd>{COMPANY_STAGE_LABEL[app.stage]}</dd>
                </div>
                <div>
                  <dt>Raising</dt>
                  <dd className="num">{money(app.roundSize, app.currency)}</dd>
                </div>
                <div>
                  <dt>Sectors</dt>
                  <dd>{app.sectors.join(", ")}</dd>
                </div>
                <div>
                  <dt>Country</dt>
                  <dd>{app.country}</dd>
                </div>
              </dl>
              {answers.length > 0 ? (
                <dl className={s.answers}>
                  {answers.map(([questionId, answer]) => (
                    <div key={questionId}>
                      <dt>{questionLabel.get(questionId) ?? "A question since removed from your form"}</dt>
                      <dd>{answer}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
            </Stack>
          </Card>

          <Card title="Fit score">
            {breakdown ? (
              <FitBreakdownView breakdown={breakdown} thesisHref={`/w/${slug}/portfolio/sourcing`} />
            ) : (
              <p className={s.muted}>The fit score appears here a moment after the application arrives.</p>
            )}
          </Card>

          <Card title="Submission checks">
            <Stack tight>
              <ValidationList checks={app.validation} />
              {duplicateOf ? (
                <p className={s.muted}>
                  Earlier application:{" "}
                  <Link href={`${base}/${duplicateOf.id}`}>
                    {duplicateOf.companyName}, {dateTime(duplicateOf.submittedAt)}
                  </Link>
                </p>
              ) : null}
            </Stack>
          </Card>
        </Stack>

        <div className={s.side}>
          <Card title="Deck">
            {deck ? (
              <Stack tight>
                <p className="num">
                  {deck.filename} · {fileSize(deck.sizeBytes)}
                </p>
                <p>
                  <a href={`/api/files/${deck.id}`} target="_blank" rel="noopener noreferrer">
                    Open the deck
                  </a>
                </p>
                <p className={s.muted}>Each opening is logged. The deck stays private to {ctx.workspace.name}.</p>
              </Stack>
            ) : (
              <p className={s.muted}>No deck is attached to this application.</p>
            )}
          </Card>

          <Card title="Scorecard">
            <Stack tight>
              {order ? (
                <>
                  <p>
                    {review?.signed ? (
                      <Pill tone="ok">Reviewed by RoundPath</Pill>
                    ) : (
                      <Pill tone={ORDER_STATE[order.state].tone}>{ORDER_STATE[order.state].label}</Pill>
                    )}
                  </p>
                  {review?.signed ? (
                    <a href="#human-review">Read the signed scorecard</a>
                  ) : scorecard ? (
                    <a href="#scorecard">Read the scorecard</a>
                  ) : order.state === "failed" && order.failureReason ? (
                    <p className={s.muted}>{order.failureReason}</p>
                  ) : (
                    <p className={s.muted}>{ORDER_STATE[order.state].detail}</p>
                  )}
                </>
              ) : (
                <p className={s.muted}>
                  {app.scoringStatus === "failed"
                    ? (app.scoringError ?? "Scoring failed. Score it again to retry.")
                    : deck
                      ? "The scorecard is ordered as soon as scoring starts, and is ready within ten minutes."
                      : "Without a deck there is no scorecard."}
                </p>
              )}
              {founderLink ? <FounderLinkStatus link={founderLink} current={founderLink.orderId === order?.id} /> : null}
              {founderLink && !founderLink.revokedAt && canAct ? (
                <div>
                  <FounderLinkOff founderName={app.founderName} turnOff={turnOffFounderLinkAction.bind(null, slug, app.id)} />
                </div>
              ) : null}
            </Stack>
          </Card>

          <Card title="Human review">
            <HumanReviewCard
              stage={app.stage}
              review={review}
              check={reviewCheck}
              payment={paymentReturn(query.payment)}
              paymentsReady={paymentsReady()}
              orderLocked={orderLocked}
              canManage={canManageReview}
              pay={requestReviewAction.bind(null, slug, app.id)}
              withdraw={withdrawReviewAction.bind(null, slug, app.id)}
            />
          </Card>

          {app.status === "passed" && app.passReason ? (
            <Card title="Why you passed">
              <p>{app.passReason}</p>
            </Card>
          ) : null}

          <Card title="Founder consent">
            <Stack tight>
              <p className={s.muted}>Agreed {dateTime(app.consentedAt)} to share:</p>
              <ul className={s.notes}>
                {app.consentedFields.map((key) => (
                  <li key={key}>
                    {FIELD_LABEL.get(key) ?? questionLabel.get(key.replace(/^answers\./, "")) ?? key}
                  </li>
                ))}
              </ul>
            </Stack>
          </Card>
        </div>
      </div>

      {review && review.order.paidAt ? <PaidReview ctx={ctx} slug={slug} applicationId={app.id} review={review} /> : null}

      {scorecard ? (
        review?.signed ? (
          <details id="scorecard" className={s.aiScorecard}>
            <summary>The AI scorecard the reviewers started from</summary>
            <ScorecardView view={scorecard} linkCitations />
          </details>
        ) : (
          <section id="scorecard" aria-label="Deck scorecard">
            <ScorecardView view={scorecard} linkCitations />
          </section>
        )
      ) : null}
    </Stack>
  );
}

export default function ApplicationDetailPage(props: PageProps<"/w/[slug]/portfolio/applications/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={4} />}>
      <ApplicationDetail {...props} />
    </Suspense>
  );
}
