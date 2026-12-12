import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AddCompanyButton } from "@/components/portfolio/companies/CompanyDialogs";
import { CompaniesTable, type CompanyListRow } from "@/components/portfolio/companies/CompaniesTable";
import { PortfolioTrends } from "@/components/portfolio/companies/PortfolioTrends";
import { HoldingsPreview } from "@/components/portfolio/positions/HoldingsPreview";
import hs from "@/components/portfolio/positions/holdings.module.css";
import { Kpis, PageHeader, Stack } from "@/components/ui/Layout";
import { ReadOnlyBanner, SoftWall } from "@/components/ui/SoftWall";
import { Alert, EmptyState, PageSkeleton } from "@/components/ui/States";
import { canView } from "@/lib/entitlements";
import { integer, isoDate } from "@/lib/format";
import { listCompanies, listCompanyUpdates, loadHoldingsPreview, updateLinkUrl } from "@/lib/portfolio/companies";
import { TREND_MONTHS, companySnapshot, portfolioMrr, portfolioRunway, trendEnd } from "@/lib/portfolio/companies-rules";
import { canEditHoldings } from "@/lib/portfolio/positions";
import {
  OVERDUE_FROM_DAY,
  REMINDERS_FROM_DAY,
  RUNWAY_ALERT_MONTHS,
  periodsEndingWith,
  runwayLabel,
} from "@/lib/portfolio/updates-rules";
import { requireWorkspace } from "@/lib/session";

export const metadata: Metadata = { title: "Companies" };

const TITLE = "Companies";
const DESCRIPTION = "Your portfolio companies and their monthly updates: MRR, burn, runway and headcount, sent by founders through a link.";

async function Companies({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "investor") notFound();
  const workspaceId = ctx.workspace.id;

  if (!canView(ctx.access, "portfolio")) {
    const preview = await loadHoldingsPreview(workspaceId);
    return (
      <>
        <PageHeader title={TITLE} description={DESCRIPTION} />
        <SoftWall
          ctx={ctx}
          feature="portfolio"
          title="Monthly founder updates without chasing"
          description="Founders post MRR, burn, cash, runway and headcount through a link, no login. Reminders go out when an update is missing, and runway under six months is flagged."
          preview={<HoldingsPreview preview={preview} columns={["MRR", "Runway", "Monthly update"]} />}
        />
      </>
    );
  }

  const [companies, updates] = await Promise.all([listCompanies(workspaceId), listCompanyUpdates(workspaceId)]);
  const canEdit = canEditHoldings(ctx);
  const today = isoDate(new Date());
  const byCompany = Map.groupBy(updates, (u) => u.companyId);
  const rows: CompanyListRow[] = companies.map((company) => ({
    company,
    snapshot: companySnapshot({ updatesEnabled: company.updatesEnabled, addedOn: isoDate(company.createdAt) }, byCompany.get(company.id) ?? [], today),
    updateUrl: updateLinkUrl(company.updateSlug),
  }));
  const lowRunway = rows.filter((r) => r.snapshot.runwayAlert);
  const enabled = rows.filter((r) => r.snapshot.status !== "off");
  const periods = periodsEndingWith(trendEnd(updates, today), TREND_MONTHS);
  const add = <AddCompanyButton slug={slug} disabled={!canEdit} />;

  return (
    <Stack>
      <PageHeader title={TITLE} description={DESCRIPTION} actions={add} />
      <ReadOnlyBanner ctx={ctx} feature="portfolio" />

      {companies.length === 0 ? (
        <EmptyState title="No portfolio companies yet" actions={add}>
          Add a company to get its update link. Founders post a monthly update through it, and you see the trend here.
        </EmptyState>
      ) : (
        <>
          <Kpis
            items={[
              { label: "Companies", value: integer(companies.length) },
              {
                label: "Last month’s update in",
                value: `${integer(enabled.filter((r) => r.snapshot.status === "on_time").length)} of ${integer(enabled.length)}`,
              },
              { label: "Updates overdue", value: integer(rows.filter((r) => r.snapshot.status === "overdue").length) },
              { label: `Runway under ${RUNWAY_ALERT_MONTHS} months`, value: integer(lowRunway.length) },
            ]}
          />
          {lowRunway.length > 0 ? (
            <Alert tone="warn" title={`Runway under ${RUNWAY_ALERT_MONTHS} months`}>
              {lowRunway.map((r, i) => (
                <span key={r.company.id}>
                  {i > 0 ? ", " : ""}
                  <Link href={`/w/${slug}/portfolio/companies/${r.company.id}`}>{r.company.name}</Link> ({runwayLabel(r.snapshot.runway)})
                </span>
              ))}
            </Alert>
          ) : null}
          <CompaniesTable slug={slug} rows={rows} canEdit={canEdit} />
          <p className={hs.sub}>
            Updates cover last month. They’re due by the {OVERDUE_FROM_DAY}th; from the {REMINDERS_FROM_DAY}th, founders with
            an email on file get a reminder, at most once a week.
          </p>
          {updates.length > 0 ? (
            <section className={hs.section} aria-labelledby="trends-title">
              <div className={hs.sectionHead}>
                <h2 id="trends-title">Across the portfolio</h2>
              </div>
              <PortfolioTrends mrr={portfolioMrr(updates, periods)} runway={portfolioRunway(updates, periods)} />
            </section>
          ) : null}
        </>
      )}
    </Stack>
  );
}

export default function CompaniesPage({ params }: PageProps<"/w/[slug]/portfolio/companies">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={3} />}>
      <Companies params={params} />
    </Suspense>
  );
}
