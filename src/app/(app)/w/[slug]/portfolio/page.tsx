import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PortfolioWall } from "@/components/portfolio/deals/PortfolioWall";
import { FundTiles } from "@/components/portfolio/home/FundTiles";
import { AwaitingAction, LateUpdates, StageStrip } from "@/components/portfolio/home/HomePanels";
import s from "@/components/portfolio/home/home.module.css";
import { ButtonLink } from "@/components/ui/Button";
import { PageHeader, Stack } from "@/components/ui/Layout";
import { ReadOnlyBanner } from "@/components/ui/SoftWall";
import { EmptyState, PageSkeleton } from "@/components/ui/States";
import { canView } from "@/lib/entitlements";
import { isoDate } from "@/lib/format";
import { loadVehicleMetrics } from "@/lib/portfolio/fund";
import { loadPortfolioHome } from "@/lib/portfolio/home";
import { requireWorkspace } from "@/lib/session";

const TITLE = "Portfolio";
const DESCRIPTION = "Your pipeline at a glance, what needs doing this week and which founders owe an update.";

async function PortfolioHome({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "investor") notFound();
  const sourcing = (
    <ButtonLink href={`/w/${slug}/portfolio/sourcing`} variant="secondary">
      Open Sourcing
    </ButtonLink>
  );
  if (!canView(ctx.access, "portfolio")) {
    return (
      <>
        <PageHeader title={TITLE} description={DESCRIPTION} actions={sourcing} />
        <PortfolioWall
          ctx={ctx}
          title="See your deal flow at a glance"
          description="Deals by stage, next steps due this week and late founder updates, with a pipeline, signed diligence and IC memos behind them."
        />
      </>
    );
  }

  const today = isoDate(new Date());
  const [home, books] = await Promise.all([loadPortfolioHome(ctx.workspace.id, today), loadVehicleMetrics(ctx.workspace.id, today)]);

  return (
    <>
      <PageHeader
        title={TITLE}
        description={DESCRIPTION}
        actions={
          <>
            <ButtonLink href={`/w/${slug}/portfolio/deals`}>Open deals</ButtonLink>
            {sourcing}
          </>
        }
      />
      <Stack>
        <ReadOnlyBanner ctx={ctx} feature="portfolio" />
        <section className={s.section} aria-labelledby="pipeline-title">
          <h2 id="pipeline-title">Pipeline</h2>
          {home.total === 0 ? (
            <EmptyState
              title="No deals yet"
              actions={
                <>
                  <ButtonLink href={`/w/${slug}/portfolio/deals`}>Add a deal</ButtonLink>
                  {sourcing}
                </>
              }
            >
              Add companies by hand or from Sourcing. Counts by stage, due next steps and late updates show here.
            </EmptyState>
          ) : (
            <StageStrip slug={slug} counts={home.counts} />
          )}
        </section>
        <div className={s.split}>
          <AwaitingAction slug={slug} deals={home.awaiting} today={today} />
          <LateUpdates slug={slug} companies={home.lateUpdates} withUpdates={home.companiesWithUpdates} />
        </div>
        <FundTiles slug={slug} books={books} />
      </Stack>
    </>
  );
}

export default function PortfolioPage({ params }: PageProps<"/w/[slug]/portfolio">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={3} />}>
      <PortfolioHome params={params} />
    </Suspense>
  );
}
