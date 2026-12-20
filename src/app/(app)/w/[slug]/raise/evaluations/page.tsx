import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import s from "@/components/evaluate/evaluate.module.css";
import { OrdersTable } from "@/components/evaluate/OrdersTable";
import { ButtonLink } from "@/components/ui/Button";
import { Kpis, PageHeader, Stack } from "@/components/ui/Layout";
import { ReadOnlyBanner } from "@/components/ui/SoftWall";
import { EmptyState, PageSkeleton } from "@/components/ui/States";
import { canUse } from "@/lib/entitlements";
import { includedProOrdersThisMonth, listOrders } from "@/lib/evaluate/orders";
import { EVALUATION_DISCLAIMER, PRIVACY_NOTE, proAllowanceLeft } from "@/lib/evaluate/tiers";
import { integer } from "@/lib/format";
import { hasRole, requireWorkspace } from "@/lib/session";

export const metadata: Metadata = { title: "Evaluations" };

const DESCRIPTION =
  "See your round the way an investment committee will: a grade, eight scored dimensions, red flags and the questions investors ask first, with every figure cited to its file and page.";

async function Evaluations({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "founder") notFound();
  const workspaceId = ctx.workspace.id;
  const [orders, proUsed] = await Promise.all([listOrders(workspaceId), includedProOrdersThisMonth(workspaceId, new Date())]);

  const canOrder = hasRole(ctx, "member") && ctx.access.mode !== "read_only";
  const newHref = `/w/${slug}/raise/evaluations/new`;
  const released = orders.filter((o) => o.state === "released" || o.state === "shared").length;

  return (
    <Stack>
      <PageHeader title="Evaluations" description={DESCRIPTION} actions={canOrder ? <ButtonLink href={newHref}>New evaluation</ButtonLink> : null} />
      <ReadOnlyBanner ctx={ctx} feature="evaluate_pro_monthly" />
      {orders.length === 0 ? (
        <EmptyState
          title="No evaluations yet"
          actions={canOrder ? <ButtonLink href={`${newHref}?tier=snapshot`}>Start with a free Snapshot</ButtonLink> : undefined}
        >
          Upload your deck and model. Claude reads every page, a fixed engine does the maths, and you get your grade and the
          gaps to fix first.
        </EmptyState>
      ) : (
        <>
          <Kpis
            items={[
              { label: "Evaluations", value: integer(orders.length) },
              { label: "Released", value: integer(released) },
              {
                label: "Pro left this month",
                value: canUse(ctx.access, "evaluate_pro_monthly") ? integer(proAllowanceLeft(proUsed)) : "Not on your plan",
              },
            ]}
          />
          <OrdersTable slug={slug} orders={orders} />
        </>
      )}
      <p className={s.small}>
        {EVALUATION_DISCLAIMER} {PRIVACY_NOTE}
      </p>
    </Stack>
  );
}

export default function EvaluationsPage({ params }: PageProps<"/w/[slug]/raise/evaluations">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={3} />}>
      <Evaluations params={params} />
    </Suspense>
  );
}
