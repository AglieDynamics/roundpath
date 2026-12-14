import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { z } from "zod";
import { NewEvaluationForm } from "@/components/evaluate/NewEvaluationForm";
import { PremiumTerms } from "@/components/evaluate/PremiumTerms";
import { ProPreview } from "@/components/evaluate/ProPreview";
import { TierChoice } from "@/components/evaluate/TierChoice";
import { ButtonLink } from "@/components/ui/Button";
import { PageHeader, Stack } from "@/components/ui/Layout";
import { ReadOnlyBanner, SoftWall } from "@/components/ui/SoftWall";
import { Alert, EmptyState, PageSkeleton } from "@/components/ui/States";
import { paymentsReady } from "@/lib/billing/stripe";
import { canUse } from "@/lib/entitlements";
import { isCurrency, type EvaluationPrefill } from "@/lib/evaluate/figures-form";
import { inputStageFor } from "@/lib/evaluate/inputs";
import { evaluationPrefill, getOrder, includedProOrdersThisMonth } from "@/lib/evaluate/orders";
import { rereviewFor } from "@/lib/evaluate/premium-orders";
import { calendarMonth, isOrderableTier, PAYMENTS_NOT_READY, proAllowanceLeft, TIER_LABEL } from "@/lib/evaluate/tiers";
import { date } from "@/lib/format";
import { checkRereview } from "@/lib/review/rules";
import { hasRole, requireWorkspace, type WorkspaceContext } from "@/lib/session";

export const metadata: Metadata = { title: "New evaluation" };

/** "Read my files" reads the material while the person waits, and ordering starts the draft right after the response. */
export const maxDuration = 300;

async function NewEvaluation({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "founder") notFound();
  const { tier: rawTier, rereview: rawRereview } = await searchParams;
  const requested = typeof rawTier === "string" ? rawTier : undefined;
  const tier = isOrderableTier(requested) ? requested : null;
  const rereviewOf = tier === "premium" && typeof rawRereview === "string" ? rawRereview : null;
  if (rereviewOf !== null) return <RereviewStep ctx={ctx} orderId={rereviewOf} />;
  const workspaceId = ctx.workspace.id;
  const now = new Date();

  const [prefill, proUsed] = await Promise.all([
    evaluationPrefill(workspaceId, ctx.workspace.name),
    includedProOrdersThisMonth(workspaceId, now),
  ]);
  const proUnlocked = canUse(ctx.access, "evaluate_pro_monthly");
  const proLeft = proAllowanceLeft(proUsed);
  const canOrder = hasRole(ctx, "member") && ctx.access.mode !== "read_only";
  const back = <ButtonLink href={`/w/${slug}/raise/evaluations`} variant="secondary">All evaluations</ButtonLink>;

  let step: ReactNode = null;
  if (!canOrder) {
    step =
      ctx.access.mode === "read_only" ? null : (
        <Alert>Viewers can read evaluations but not order them. Ask the workspace owner for member access.</Alert>
      );
  } else if (tier === "pro" && !proUnlocked) {
    step = (
      <SoftWall
        ctx={ctx}
        feature="evaluate_pro_monthly"
        title="The full scorecard, every figure cited"
        description="Pro scores all eight dimensions with the evidence behind each score, flags what would worry an investor, runs the bear case and an indicative valuation, and writes the IC memo."
        preview={<ProPreview company={prefill.company} stage={prefill.stage} />}
      />
    );
  } else if (tier === "pro" && proLeft === 0) {
    step = (
      <EmptyState
        title="This month’s Pro evaluation is used"
        actions={<ButtonLink href={`/w/${slug}/raise/evaluations/new?tier=snapshot`}>Order a Snapshot</ButtonLink>}
      >
        Founder Pro includes one Pro evaluation a month. The next one is available from {date(calendarMonth(now).end)}.
      </EmptyState>
    );
  } else if (tier === "premium" && !paymentsReady()) {
    step = (
      <>
        <EmptyState title="Card payments aren’t set up yet">{PAYMENTS_NOT_READY}</EmptyState>
        <PremiumTerms />
      </>
    );
  } else if (tier === "premium") {
    step = (
      <>
        <PremiumTerms />
        <NewEvaluationForm slug={slug} tier={tier} prefill={prefill} />
      </>
    );
  } else if (tier) {
    step = <NewEvaluationForm slug={slug} tier={tier} prefill={prefill} />;
  }

  return (
    <Stack>
      <PageHeader
        title={tier ? `New ${TIER_LABEL[tier]} evaluation` : "New evaluation"}
        description="Choose what you need, upload your material and confirm the round figures the engine runs on."
        actions={back}
      />
      <ReadOnlyBanner ctx={ctx} feature="evaluate_pro_monthly" />
      <TierChoice slug={slug} current={tier} pro={{ unlocked: proUnlocked, left: proLeft }} premium={{ paymentsReady: paymentsReady() }} />
      {step}
    </Stack>
  );
}

/**
 * The free re-review of a released Premium order: new material and figures, starting from
 * the original order's company and round. Explains why when it isn't available.
 */
async function RereviewStep({ ctx, orderId }: { ctx: WorkspaceContext; orderId: string }) {
  const slug = ctx.workspace.slug;
  const original = z.uuid().safeParse(orderId).success ? await getOrder(ctx.workspace.id, orderId) : null;
  if (!original || original.tier !== "premium") notFound();
  const orderHref = `/w/${slug}/raise/evaluations/${original.id}`;
  const back = <ButtonLink href={orderHref} variant="secondary">Back to the report</ButtonLink>;
  const check = checkRereview({
    releasedAt: original.releasedAt,
    now: new Date(),
    isRereview: original.rereviewOfOrderId !== null,
    alreadyRequested: (await rereviewFor(original.id, ctx.workspace.id)) !== null,
  });
  const canOrder = hasRole(ctx, "member") && ctx.access.mode !== "read_only";

  let step: ReactNode;
  if (!check.ok) {
    step = <EmptyState title="The free re-review isn’t available" actions={back}>{check.reason}</EmptyState>;
  } else if (!canOrder) {
    step =
      ctx.access.mode === "read_only" ? null : (
        <Alert>Viewers can read evaluations but not order them. Ask the workspace owner for member access.</Alert>
      );
  } else {
    const inputs = original.inputs;
    // Company and stage are the original order's: the server refuses a re-review naming others.
    const prefill: EvaluationPrefill = {
      company: original.companyName,
      stage: inputStageFor(original.stage),
      currency: inputs && isCurrency(inputs.currency) ? inputs.currency : "EUR",
      roundSize: inputs?.roundSize ?? null,
    };
    step = <NewEvaluationForm slug={slug} tier="premium" prefill={prefill} rereviewOf={original.id} />;
  }

  return (
    <Stack>
      <PageHeader
        title={`Free re-review: ${original.companyName}`}
        description="Upload the material with the gaps fixed and confirm the figures. It goes through the same six signed gates, at no charge."
        actions={back}
      />
      <ReadOnlyBanner ctx={ctx} feature="evaluate_pro_monthly" />
      {step}
    </Stack>
  );
}

export default function NewEvaluationPage({ params, searchParams }: PageProps<"/w/[slug]/raise/evaluations/new">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={3} />}>
      <NewEvaluation params={params} searchParams={searchParams} />
    </Suspense>
  );
}
