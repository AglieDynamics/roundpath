import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { CompanyKpiCharts, CompanyMarks, UpdatesHistory } from "@/components/portfolio/companies/CompanyDetail";
import { ManageCompanyButton } from "@/components/portfolio/companies/CompanyDialogs";
import { UPDATE_STATUS_TONE, companyMeta } from "@/components/portfolio/companies/company-display";
import s from "@/components/portfolio/companies/companies.module.css";
import { HoldingsPreview } from "@/components/portfolio/positions/HoldingsPreview";
import { AddPositionButton } from "@/components/portfolio/positions/PositionForm";
import { PositionsTable } from "@/components/portfolio/positions/PositionsTable";
import hs from "@/components/portfolio/positions/holdings.module.css";
import { Kpis, PageHeader, Pill, Stack } from "@/components/ui/Layout";
import { ReadOnlyBanner, SoftWall } from "@/components/ui/SoftWall";
import { ButtonLink } from "@/components/ui/Button";
import { EmptyState, PageSkeleton } from "@/components/ui/States";
import { canView } from "@/lib/entitlements";
import { integer, isoDate, money } from "@/lib/format";
import { findCompany, listCompanies, listCompanyUpdates, loadHoldingsPreview, updateLinkUrl } from "@/lib/portfolio/companies";
import { TREND_MONTHS, companySnapshot, trendEnd } from "@/lib/portfolio/companies-rules";
import { canEditHoldings, countCountedPositions, listPositions } from "@/lib/portfolio/positions";
import { positionLimitReached } from "@/lib/portfolio/positions-rules";
import { RUNWAY_ALERT_MONTHS, UPDATE_STATUS_LABEL, periodLabel, periodsEndingWith, runwayLabel } from "@/lib/portfolio/updates-rules";
import { listVehicles } from "@/lib/portfolio/vehicles";
import { requireWorkspace } from "@/lib/session";

export const metadata: Metadata = { title: "Company" };

async function CompanyPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "investor") notFound();
  const workspaceId = ctx.workspace.id;

  if (!canView(ctx.access, "portfolio")) {
    const preview = await loadHoldingsPreview(workspaceId);
    return (
      <>
        <PageHeader title="Company" />
        <SoftWall
          ctx={ctx}
          feature="portfolio"
          title="Each company’s positions, KPIs and updates in one place"
          description="Trend charts for MRR, burn, cash, runway and headcount, every founder update with highlights and asks, and the full mark history."
          preview={<HoldingsPreview preview={preview} columns={["MRR", "Runway", "Latest mark"]} />}
        />
      </>
    );
  }
  if (!z.uuid().safeParse(id).success) notFound();
  const company = await findCompany(workspaceId, id);
  if (!company) notFound();

  const [updates, positions, vehicles, companies, counted] = await Promise.all([
    listCompanyUpdates(workspaceId, { companyId: id }),
    listPositions(workspaceId, { companyId: id }),
    listVehicles(workspaceId),
    listCompanies(workspaceId),
    countCountedPositions(workspaceId),
  ]);
  const today = isoDate(new Date());
  const canEdit = canEditHoldings(ctx);
  const snapshot = companySnapshot({ updatesEnabled: company.updatesEnabled, addedOn: isoDate(company.createdAt) }, updates, today);
  const { latest } = snapshot;
  const vehicleOptions = vehicles.map((v) => ({ id: v.id, name: v.name, currency: v.currency }));
  const companyOptions = companies.map((c) => ({ id: c.id, name: c.name }));
  // Without a vehicle, or at the plan limit, positions are added from the Positions page (which explains why).
  const offerAddPosition = vehicles.length > 0 && !positionLimitReached(counted, ctx.access.limits.positions);
  const meta = companyMeta(company);

  return (
    <>
      <Link href={`/w/${slug}/portfolio/companies`} className={hs.back}>
        <span aria-hidden="true">←</span> Companies
      </Link>
      <Stack>
        <PageHeader
          title={company.name}
          description={
            <span className={s.meta}>
              {meta ? <span>{meta}</span> : null}
              {company.website ? (
                <a href={company.website} target="_blank" rel="noopener noreferrer">
                  {company.website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}
                </a>
              ) : null}
            </span>
          }
          actions={
            <>
              <ManageCompanyButton
                slug={slug}
                label="Edit company"
                disabled={!canEdit}
                company={{
                  id: company.id,
                  name: company.name,
                  website: company.website,
                  sector: company.sector,
                  stage: company.stage,
                  country: company.country,
                  founderEmail: company.founderEmail,
                  updatesEnabled: company.updatesEnabled,
                  updateUrl: updateLinkUrl(company.updateSlug),
                  hasPositions: company.positions > 0,
                }}
              />
              {offerAddPosition ? (
                <AddPositionButton
                  slug={slug}
                  vehicles={vehicleOptions}
                  companies={companyOptions}
                  defaultCompanyId={company.id}
                  disabled={!canEdit}
                  variant="secondary"
                />
              ) : null}
            </>
          }
        />
        <ReadOnlyBanner ctx={ctx} feature="portfolio" />

        <Kpis
          items={[
            { label: latest ? `MRR, ${periodLabel(latest.period)}` : "MRR", value: money(latest?.mrr, latest?.currency) },
            { label: "Net burn", value: money(latest?.burn, latest?.currency) },
            { label: snapshot.runwayAlert ? `Runway, under ${RUNWAY_ALERT_MONTHS} months` : "Runway", value: runwayLabel(snapshot.runway) },
            { label: "Headcount", value: integer(latest?.headcount) },
          ]}
        />
        <div className={s.meta}>
          <Pill tone={UPDATE_STATUS_TONE[snapshot.status]}>{UPDATE_STATUS_LABEL[snapshot.status]}</Pill>
          {snapshot.runwayAlert ? <Pill tone="danger">Runway under {RUNWAY_ALERT_MONTHS} months</Pill> : null}
          <span>{company.founderEmail ? `Reminders go to ${company.founderEmail}` : "No founder email: no reminders"}</span>
        </div>

        <section className={hs.section} aria-labelledby="kpi-title">
          <div className={hs.sectionHead}>
            <h2 id="kpi-title">KPI trends</h2>
          </div>
          {latest ? (
            <CompanyKpiCharts updates={updates} periods={periodsEndingWith(trendEnd(updates, today), TREND_MONTHS)} currency={latest.currency} />
          ) : (
            <EmptyState title="No updates yet">
              Send the founder the update link (Edit company has it). Charts start with the first monthly update.
            </EmptyState>
          )}
        </section>

        <section className={hs.section} aria-labelledby="positions-title">
          <div className={hs.sectionHead}>
            <h2 id="positions-title">Positions</h2>
          </div>
          {positions.length === 0 ? (
            <EmptyState
              title="No positions in this company"
              actions={
                <ButtonLink href={`/w/${slug}/portfolio/positions${vehicles.length === 0 ? "#vehicles" : ""}`} variant="secondary">
                  Open Positions
                </ButtonLink>
              }
            >
              {vehicles.length === 0 ? "Add a vehicle on the Positions page first, then record what you hold." : "Add a position on the Positions page to record what you hold."}
            </EmptyState>
          ) : (
            <PositionsTable
              slug={slug}
              rows={positions}
              caption={`Positions in ${company.name}`}
              edit={{ slug, vehicles: vehicleOptions, companies: companyOptions, canEdit }}
            />
          )}
        </section>

        <section className={hs.section} aria-labelledby="updates-title">
          <div className={hs.sectionHead}>
            <h2 id="updates-title">Monthly updates</h2>
          </div>
          {updates.length === 0 ? <p className={hs.muted}>No updates yet.</p> : <UpdatesHistory updates={updates} />}
        </section>

        <section className={hs.section} aria-labelledby="marks-title">
          <div className={hs.sectionHead}>
            <h2 id="marks-title">Mark history</h2>
          </div>
          <CompanyMarks positions={positions} />
        </section>
      </Stack>
    </>
  );
}

export default function PortfolioCompanyPage({ params }: PageProps<"/w/[slug]/portfolio/companies/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={4} />}>
      <CompanyPage params={params} />
    </Suspense>
  );
}
