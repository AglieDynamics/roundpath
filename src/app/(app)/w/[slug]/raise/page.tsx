import { notFound } from "next/navigation";
import { Suspense } from "react";
import { RoundDashboard } from "@/components/raise/dashboard/RoundDashboard";
import { ExportMenu } from "@/components/raise/dashboard/ExportMenu";
import { AddInvestors } from "@/components/raise/pipeline/AddInvestors";
import { PipelineBoard } from "@/components/raise/pipeline/PipelineBoard";
import { RaiseWall } from "@/components/raise/pipeline/RaiseWall";
import { RecentDeckViews, TasksDueSoon } from "@/components/raise/pipeline/RaiseOverview";
import { RoundDialog } from "@/components/raise/pipeline/RoundDialog";
import { RoundHeader } from "@/components/raise/pipeline/RoundHeader";
import s from "@/components/raise/pipeline/pipeline.module.css";
import { ButtonLink } from "@/components/ui/Button";
import { Kpis, PageHeader, Stack } from "@/components/ui/Layout";
import { ReadOnlyBanner } from "@/components/ui/SoftWall";
import { EmptyState, PageSkeleton } from "@/components/ui/States";
import { canUse, canView } from "@/lib/entitlements";
import { integer } from "@/lib/format";
import { currentRound } from "@/lib/raise/add-investors";
import { canEditRaise, loadRaiseHome } from "@/lib/raise/pipeline";
import { hasRole, requireWorkspace } from "@/lib/session";

const TITLE = "Raise";
const DESCRIPTION = "Your round, your investor pipeline and what to do next.";

async function RaiseHome({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "founder") notFound();
  if (!canView(ctx.access, "raise_crm")) {
    return (
      <>
        <PageHeader title={TITLE} description={DESCRIPTION} />
        <RaiseWall
          ctx={ctx}
          title="Run your raise from one board"
          description="Track every investor from first intro to committed, with outreach, tasks, deck views and a round report for your board."
        />
      </>
    );
  }

  const workspaceId = ctx.workspace.id;
  const canEdit = canEditRaise(ctx);
  const round = await currentRound(workspaceId);
  if (!round) {
    return (
      <>
        <PageHeader title={TITLE} description={DESCRIPTION} actions={<ExportMenu slug={slug} />} />
        <Stack>
          <ReadOnlyBanner ctx={ctx} feature="raise_crm" />
          <EmptyState title="No open round" actions={canEdit ? <RoundDialog slug={slug} round={null} /> : undefined}>
            Set a target, currency and close date to start your pipeline.
          </EmptyState>
        </Stack>
      </>
    );
  }

  const { today, cards, summary, tasksDue, deckViews, shortlist } = await loadRaiseHome(ctx, round);
  // Viewers never add investors; members of a read-only workspace see the action disabled.
  const addInvestors = hasRole(ctx, "member") ? (
    <AddInvestors slug={slug} shortlist={shortlist} disabled={!canUse(ctx.access, "raise_crm")} />
  ) : null;

  return (
    <>
      <PageHeader
        title={TITLE}
        description={DESCRIPTION}
        actions={
          <>
            {addInvestors}
            <ExportMenu slug={slug} />
          </>
        }
      />
      <Stack>
        <ReadOnlyBanner ctx={ctx} feature="raise_crm" />
        <RoundHeader
          slug={slug}
          round={{ name: round.name, currency: round.currency, targetAmount: round.targetAmount, targetClose: round.targetClose }}
          committed={summary.committed}
          progress={summary.progress}
          today={today}
          canEdit={canEdit}
        />
        <Kpis
          items={[
            { label: "Active investors", value: integer(summary.kpis.active) },
            { label: "In meetings or later", value: integer(summary.kpis.meetingOrLater) },
            { label: "Overdue next steps", value: integer(summary.kpis.overdue) },
            { label: "Deck views, last 7 days", value: integer(deckViews.count) },
          ]}
        />
        <div className={s.split}>
          <TasksDueSoon slug={slug} tasks={tasksDue} today={today} canEdit={canEdit} />
          <RecentDeckViews slug={slug} views={deckViews.recent} total={deckViews.count} />
        </div>
        <section className={s.formStack} aria-labelledby="pipeline-title">
          <div className={s.sectionHead}>
            <h2 id="pipeline-title">Pipeline</h2>
          </div>
          <PipelineBoard
            slug={slug}
            cards={cards}
            currency={round.currency}
            today={today}
            canEdit={canEdit}
            emptyActions={
              <>
                {addInvestors}
                <ButtonLink href="/match" variant="secondary">
                  Find investors in Match
                </ButtonLink>
              </>
            }
          />
        </section>
        {cards.length > 0 ? (
          <section className={s.formStack} aria-labelledby="dashboard-title">
            <div className={s.sectionHead}>
              <h2 id="dashboard-title">Round dashboard</h2>
            </div>
            <RoundDashboard summary={summary} currency={round.currency} />
          </section>
        ) : null}
      </Stack>
    </>
  );
}

export default function RaisePage({ params }: PageProps<"/w/[slug]/raise">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={4} />}>
      <RaiseHome params={params} />
    </Suspense>
  );
}
