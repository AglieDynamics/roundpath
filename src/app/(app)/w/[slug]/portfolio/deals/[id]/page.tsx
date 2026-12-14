import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { HubspotDealLink } from "@/components/integrations/hubspot/HubspotDealLink";
import { DealDetailsForm } from "@/components/portfolio/deals/DealDetailsForm";
import { DealDocuments } from "@/components/portfolio/deals/DealDocuments";
import { DealHistory } from "@/components/portfolio/deals/DealHistory";
import { DealStageControl } from "@/components/portfolio/deals/DealStageControl";
import { DeleteDeal } from "@/components/portfolio/deals/DeleteDeal";
import { DiligenceChecklist } from "@/components/portfolio/deals/DiligenceChecklist";
import { IcMemoEditor } from "@/components/portfolio/deals/IcMemoEditor";
import { PortfolioWall } from "@/components/portfolio/deals/PortfolioWall";
import s from "@/components/portfolio/deals/deals.module.css";
import { listingDeckHref } from "@/components/portfolio/sourcing/ListingCard";
import { ButtonLink } from "@/components/ui/Button";
import { Card, PageHeader } from "@/components/ui/Layout";
import { ReadOnlyBanner } from "@/components/ui/SoftWall";
import { PageSkeleton } from "@/components/ui/States";
import { displayHost } from "@/lib/directory/types";
import { canUse, canView } from "@/lib/entitlements";
import { date, money } from "@/lib/format";
import { listMembers } from "@/lib/members/membership";
import {
  canEditDeals,
  loadDeal,
  loadDealDocuments,
  loadDealHistory,
  loadDiligence,
  loadMemo,
} from "@/lib/portfolio/deals";
import { DEAL_SOURCE_LABEL } from "@/lib/portfolio/deals-rules";
import { memoTemplate } from "@/lib/portfolio/ic-memo";
import { loadGeography } from "@/lib/portfolio/sourcing";
import { requireWorkspace } from "@/lib/session";
import { COMPANY_STAGE_LABEL, DEAL_STAGE_LABEL } from "@/lib/taxonomy";

async function DealPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "investor") notFound();
  if (!canView(ctx.access, "portfolio")) {
    return (
      <>
        <PageHeader title="Deal" />
        <PortfolioWall
          ctx={ctx}
          title="Keep each deal’s diligence in one place"
          description="Deck and documents, a checklist each item signed by a named person, notes, stage history and an IC memo exported to PDF or Word."
        />
      </>
    );
  }
  if (!z.uuid().safeParse(id).success) notFound();
  const workspaceId = ctx.workspace.id;
  const deal = await loadDeal(workspaceId, id);
  if (!deal) notFound();

  const [documents, diligence, memo, history, members, geography] = await Promise.all([
    loadDealDocuments(workspaceId, id),
    loadDiligence(workspaceId, id),
    loadMemo(workspaceId, id),
    loadDealHistory(workspaceId, id),
    listMembers(workspaceId),
    loadGeography(),
  ]);
  const canEdit = canEditDeals(ctx);
  const meta = [deal.companyStage ? COMPANY_STAGE_LABEL[deal.companyStage] : null, deal.country, deal.sectors.join(", ")]
    .filter(Boolean)
    .join(" · ");
  const listingDeck = deal.sourceListingWorkspaceId && deal.listing?.published && deal.listing.hasDeck ? listingDeckHref(deal.sourceListingWorkspaceId) : null;

  return (
    <>
      <Link href={`/w/${slug}/portfolio/deals`} className={s.back}>
        <span aria-hidden="true">←</span> Deals
      </Link>
      <PageHeader
        title={deal.companyName}
        description={
          meta || deal.website ? (
            <span className={s.meta}>
              {meta ? <span>{meta}</span> : null}
              {deal.website ? (
                <a href={deal.website} target="_blank" rel="noopener noreferrer">
                  {displayHost(deal.website)}
                </a>
              ) : null}
            </span>
          ) : undefined
        }
        actions={
          <>
            <HubspotDealLink workspaceId={workspaceId} dealId={deal.id} />
            {canEdit && canUse(ctx.access, "lp_reporting") ? (
              <ButtonLink href={`/w/${slug}/portfolio/coinvest/new?deal=${deal.id}`} variant="secondary">
                Share for co-invest
              </ButtonLink>
            ) : null}
            {canEdit ? <DeleteDeal slug={slug} dealId={deal.id} companyName={deal.companyName} /> : null}
          </>
        }
      />
      <div className={s.column2}>
        <ReadOnlyBanner ctx={ctx} feature="portfolio" />
        <div className={s.layout}>
          <div className={s.column2}>
            <Card title="Diligence">
              <DiligenceChecklist slug={slug} dealId={deal.id} items={diligence} userId={ctx.user.id} role={ctx.role} canEdit={canEdit} />
            </Card>
            <Card title="IC memo">
              <IcMemoEditor
                slug={slug}
                dealId={deal.id}
                memo={memo}
                template={memoTemplate(deal)}
                canEdit={canEdit}
              />
            </Card>
            <Card title="Details and notes">
              <DealDetailsForm
                slug={slug}
                dealId={deal.id}
                stage={deal.stage}
                passReason={deal.passReason}
                values={{
                  companyName: deal.companyName,
                  website: deal.website,
                  companyStage: deal.companyStage,
                  sectors: deal.sectors,
                  country: deal.country,
                  roundSize: deal.roundSize,
                  currency: deal.currency,
                  ownerId: deal.ownerId,
                  nextStep: deal.nextStep,
                  dueDate: deal.dueDate,
                  notes: deal.notes,
                }}
                members={members.map((m) => ({ userId: m.userId, name: m.name }))}
                countries={geography.countries}
                canEdit={canEdit}
              />
            </Card>
          </div>
          <div className={s.column2}>
            <Card title="Stage">
              {canEdit ? (
                <DealStageControl slug={slug} dealId={deal.id} companyName={deal.companyName} stage={deal.stage} passReason={deal.passReason} />
              ) : (
                <p>{DEAL_STAGE_LABEL[deal.stage]}</p>
              )}
              {deal.stage === "passed" && deal.passReason ? (
                <p className={s.passNote}>
                  <b>Why you passed</b>
                  {deal.passReason}
                </p>
              ) : null}
              <dl className={s.factList}>
                <div>
                  <dt>In this stage since</dt>
                  <dd>{date(deal.stageChangedAt)}</dd>
                </div>
                <div>
                  <dt>Owner</dt>
                  <dd>{deal.ownerName ?? "No owner"}</dd>
                </div>
                <div>
                  <dt>Next step</dt>
                  <dd>{deal.nextStep ? `${deal.nextStep}${deal.dueDate ? `, by ${date(deal.dueDate)}` : ""}` : "None set"}</dd>
                </div>
                <div>
                  <dt>Round</dt>
                  <dd className="num">{money(deal.roundSize, deal.currency)}</dd>
                </div>
                <div>
                  <dt>Source</dt>
                  <dd>{DEAL_SOURCE_LABEL[deal.source]}</dd>
                </div>
                {deal.fitScore !== null ? (
                  <div>
                    <dt>Fit score</dt>
                    <dd className="num">{deal.fitScore} of 100</dd>
                  </div>
                ) : null}
                {deal.applicationId ? (
                  <div>
                    <dt>Application reference</dt>
                    <dd>{deal.applicationId}</dd>
                  </div>
                ) : null}
                <div>
                  <dt>Added</dt>
                  <dd>{date(deal.createdAt)}</dd>
                </div>
              </dl>
            </Card>
            <Card title="Deck and documents">
              <div className={s.stack}>
                {listingDeck ? (
                  <p className={s.muted}>
                    The founder shares a deck on their Sourcing listing.{" "}
                    <a href={listingDeck} target="_blank" rel="noopener noreferrer" className={s.inlineLink}>
                      Open listing deck
                    </a>
                  </p>
                ) : null}
                <DealDocuments slug={slug} dealId={deal.id} documents={documents} canEdit={canEdit} />
              </div>
            </Card>
            <Card title="Stage history">
              <DealHistory entries={history} addedAt={deal.createdAt} />
            </Card>
          </div>
        </div>
      </div>
    </>
  );
}

export default function DealRoute({ params }: PageProps<"/w/[slug]/portfolio/deals/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={4} />}>
      <DealPage params={params} />
    </Suspense>
  );
}
