import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AddDealButton } from "@/components/portfolio/deals/AddDealDialog";
import { DealBoard } from "@/components/portfolio/deals/DealBoard";
import { PortfolioWall } from "@/components/portfolio/deals/PortfolioWall";
import { ButtonLink } from "@/components/ui/Button";
import { PageHeader, Stack } from "@/components/ui/Layout";
import { ReadOnlyBanner } from "@/components/ui/SoftWall";
import { PageSkeleton } from "@/components/ui/States";
import ui from "@/components/ui/ui.module.css";
import { canUse, canView } from "@/lib/entitlements";
import { isoDate } from "@/lib/format";
import { listMembers } from "@/lib/members/membership";
import { canEditDeals, loadDealCards } from "@/lib/portfolio/deals";
import { loadGeography } from "@/lib/portfolio/sourcing";
import { hasRole, requireWorkspace } from "@/lib/session";

const TITLE = "Deals";
const DESCRIPTION = "Every company you’re looking at, from first look to closed or passed.";

async function DealsContent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "investor") notFound();
  if (!canView(ctx.access, "portfolio")) {
    return (
      <>
        <PageHeader title={TITLE} description={DESCRIPTION} />
        <PortfolioWall
          ctx={ctx}
          title="Run your deal flow on one board"
          description="Track every company from inbound to closed, with owners, next steps, signed diligence and an IC memo you export to PDF or Word."
        />
      </>
    );
  }

  const workspaceId = ctx.workspace.id;
  const [cards, members, geography] = await Promise.all([loadDealCards(workspaceId), listMembers(workspaceId), loadGeography()]);
  const today = isoDate(new Date());
  const memberOptions = members.map((m) => ({ userId: m.userId, name: m.name }));
  // Viewers never add deals; members of a read-only workspace see the action disabled.
  const addDeal = hasRole(ctx, "member") ? (
    <AddDealButton
      slug={slug}
      members={memberOptions}
      countries={geography.countries}
      currentUserId={ctx.user.id}
      disabled={!canUse(ctx.access, "portfolio")}
    />
  ) : null;

  return (
    <>
      <PageHeader
        title={TITLE}
        description={DESCRIPTION}
        actions={
          <>
            {addDeal}
            <a href={`/w/${slug}/portfolio/deals/export`} download className={`${ui.btn} ${ui.secondary}`}>
              Export CSV
            </a>
          </>
        }
      />
      <Stack>
        <ReadOnlyBanner ctx={ctx} feature="portfolio" />
        <DealBoard
          slug={slug}
          cards={cards}
          owners={memberOptions}
          today={today}
          canEdit={canEditDeals(ctx)}
          emptyActions={
            <>
              {addDeal}
              <ButtonLink href={`/w/${slug}/portfolio/sourcing`} variant="secondary">
                Find startups in Sourcing
              </ButtonLink>
            </>
          }
        />
      </Stack>
    </>
  );
}

export default function DealsPage({ params }: PageProps<"/w/[slug]/portfolio/deals">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={3} />}>
      <DealsContent params={params} />
    </Suspense>
  );
}
