import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { NewEvaluationForm } from "@/components/evaluate/NewEvaluationForm";
import { ProPreview } from "@/components/evaluate/ProPreview";
import { TierChoice } from "@/components/evaluate/TierChoice";
import { ButtonLink } from "@/components/ui/Button";
import { PageHeader, Stack } from "@/components/ui/Layout";
import { ReadOnlyBanner, SoftWall } from "@/components/ui/SoftWall";
import { Alert, EmptyState, PageSkeleton } from "@/components/ui/States";
import { canUse } from "@/lib/entitlements";
import { evaluationPrefill, includedProOrdersThisMonth } from "@/lib/evaluate/orders";
import { calendarMonth, isFounderTier, proAllowanceLeft, TIER_LABEL } from "@/lib/evaluate/tiers";
import { date } from "@/lib/format";
import { hasRole, requireWorkspace } from "@/lib/session";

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
  const { tier: rawTier } = await searchParams;
  const requested = typeof rawTier === "string" ? rawTier : undefined;
  const tier = isFounderTier(requested) ? requested : null;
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
      <TierChoice slug={slug} current={tier} pro={{ unlocked: proUnlocked, left: proLeft }} />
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
