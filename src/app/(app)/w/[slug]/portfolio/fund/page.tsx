import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AddCashFlowButton } from "@/components/portfolio/fund/CashFlowDialogs";
import { Exposure, MetricsOverTime } from "@/components/portfolio/fund/FundCharts";
import { LedgerTable } from "@/components/portfolio/fund/LedgerTable";
import { MethodNote } from "@/components/portfolio/fund/MethodNote";
import { MetricTiles } from "@/components/portfolio/fund/MetricTiles";
import s from "@/components/portfolio/fund/fund.module.css";
import { HoldingsPreview } from "@/components/portfolio/positions/HoldingsPreview";
import { PositionsTable } from "@/components/portfolio/positions/PositionsTable";
import hs from "@/components/portfolio/positions/holdings.module.css";
import { ButtonLink } from "@/components/ui/Button";
import { Kpis, PageHeader, Stack } from "@/components/ui/Layout";
import { ReadOnlyBanner, SoftWall } from "@/components/ui/SoftWall";
import { EmptyState, PageSkeleton } from "@/components/ui/States";
import { canView } from "@/lib/entitlements";
import { DASH, isoDate } from "@/lib/format";
import { listCompanies, loadHoldingsPreview } from "@/lib/portfolio/companies";
import { loadVehicleBooks, type VehicleBook } from "@/lib/portfolio/fund";
import { yearOf } from "@/lib/portfolio/metrics-calendar";
import { computeVehicleMetrics, exposure, metricsOverTime, type NavLine } from "@/lib/portfolio/metrics";
import { canEditHoldings, type PositionRow } from "@/lib/portfolio/positions";
import { INSTRUMENT_LABEL, VEHICLE_KIND_LABEL } from "@/lib/portfolio/positions-rules";
import { requireWorkspace } from "@/lib/session";
import { COMPANY_STAGE_LABEL } from "@/lib/taxonomy";

export const metadata: Metadata = { title: "Fund" };

const TITLE = "Fund";
const DESCRIPTION = "TVPI, DPI, RVPI and gross and net IRR per vehicle, from your cash flow ledger and marks. Every figure opens its inputs.";
const NOT_SET = { key: "not_set", label: "Not set" };

/** The year of a position's first investment, following conversions back to the SAFE or note. */
function entryYear(position: PositionRow, byId: Map<string, PositionRow>): number {
  let root = position;
  for (let hops = 0; root.convertedFromId && hops < 10; hops++) {
    const previous = byId.get(root.convertedFromId);
    if (!previous) break;
    root = previous;
  }
  return yearOf(root.investedOn);
}

async function exposureRows(book: VehicleBook, navLines: NavLine[], workspaceId: string) {
  const companies = new Map((await listCompanies(workspaceId)).map((c) => [c.id, c]));
  const positions = new Map(book.positions.map((p) => [p.id, p]));
  const companyOf = (line: NavLine) => companies.get(positions.get(line.positionId)?.companyId ?? "");
  return {
    sector: exposure(navLines, (line) => {
      const sector = companyOf(line)?.sector;
      return sector ? { key: sector, label: sector } : NOT_SET;
    }),
    stage: exposure(navLines, (line) => {
      const stage = companyOf(line)?.stage;
      return stage ? { key: stage, label: COMPANY_STAGE_LABEL[stage] } : NOT_SET;
    }),
    vintage: exposure(navLines, (line) => {
      const year = String(entryYear(positions.get(line.positionId)!, positions));
      return { key: year, label: year };
    }),
    company: exposure(navLines, (line) => {
      const company = companyOf(line);
      return company ? { key: company.id, label: company.name } : { key: line.positionId, label: line.companyName };
    }),
  };
}

async function Fund({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: PageProps<"/w/[slug]/portfolio/fund">["searchParams"] }) {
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
          title="Fund metrics you can trace to every flow"
          description="TVPI, DPI, RVPI and gross and net IRR per vehicle, over time, with exposure by sector, stage and vintage."
          preview={
            <Stack>
              <Kpis
                items={[
                  { label: preview.vehicles[0] ? `TVPI, ${preview.vehicles[0].name}` : "TVPI", value: DASH },
                  { label: "DPI", value: DASH },
                  { label: "Gross IRR", value: DASH },
                  { label: "Net IRR", value: DASH },
                ]}
              />
              <HoldingsPreview preview={preview} columns={["Cost", "Value", "Multiple"]} />
            </Stack>
          }
        />
      </>
    );
  }

  const today = isoDate(new Date());
  const [books, raw] = await Promise.all([loadVehicleBooks(workspaceId, today), searchParams]);
  if (books.length === 0) {
    return (
      <Stack>
        <PageHeader title={TITLE} description={DESCRIPTION} />
        <ReadOnlyBanner ctx={ctx} feature="portfolio" />
        <EmptyState title="No vehicle yet" actions={<ButtonLink href={`/w/${slug}/portfolio/positions`}>Add a vehicle</ButtonLink>}>
          Metrics are computed per vehicle: the fund, SPV, syndicate or personal book you invest through. Add one on the
          Positions page.
        </EmptyState>
      </Stack>
    );
  }

  const requested = typeof raw.vehicle === "string" ? raw.vehicle : "";
  const book = books.find((b) => b.vehicle.id === requested) ?? books[0]!;
  const { vehicle } = book;
  const currency = vehicle.currency;
  const metrics = computeVehicleMetrics(book.input);
  const points = metricsOverTime(book.input, "Today");
  const groups = await exposureRows(book, metrics.navLines, workspaceId);
  const canEdit = canEditHoldings(ctx);
  const positionLabels = Object.fromEntries(book.positions.map((p) => [p.id, `${p.companyName} · ${INSTRUMENT_LABEL[p.instrument]}`]));
  const ledgerContext = {
    slug,
    vehicleId: vehicle.id,
    currency,
    positions: book.positions.map((p) => ({ id: p.id, label: positionLabels[p.id]! })),
  };

  return (
    <Stack>
      <PageHeader title={TITLE} description={DESCRIPTION} />
      <ReadOnlyBanner ctx={ctx} feature="portfolio" />

      {books.length > 1 ? (
        <nav className={s.tabs} aria-label="Vehicles">
          {books.map((b) => (
            <Link
              key={b.vehicle.id}
              href={`/w/${slug}/portfolio/fund?vehicle=${b.vehicle.id}`}
              aria-current={b.vehicle.id === vehicle.id ? "page" : undefined}
            >
              {b.vehicle.name}
            </Link>
          ))}
        </nav>
      ) : null}

      <section className={hs.section} aria-labelledby="metrics-title">
        <div className={hs.sectionHead}>
          <div>
            <h2 id="metrics-title">{vehicle.name}</h2>
            <p>
              {VEHICLE_KIND_LABEL[vehicle.kind]} · {currency}
              {vehicle.vintage ? ` · ${vehicle.vintage} vintage` : ""} · as of today
            </p>
          </div>
        </div>
        <MetricTiles metrics={metrics} currency={currency} positions={positionLabels} vehicleName={vehicle.name} />
        <MethodNote />
      </section>

      <section className={hs.section} aria-labelledby="time-title">
        <div className={hs.sectionHead}>
          <h2 id="time-title">TVPI and IRR over time</h2>
        </div>
        <MetricsOverTime points={points} />
      </section>

      <section className={hs.section} aria-labelledby="exposure-title">
        <div className={hs.sectionHead}>
          <div>
            <h2 id="exposure-title">Exposure</h2>
            <p>Active holdings at cost and at their latest value, in {currency}.</p>
          </div>
        </div>
        <Exposure currency={currency} {...groups} />
      </section>

      <section className={hs.section} aria-labelledby="positions-title">
        <div className={hs.sectionHead}>
          <h2 id="positions-title">Positions</h2>
          <ButtonLink href={`/w/${slug}/portfolio/positions?vehicle=${vehicle.id}`} variant="secondary" size="small">
            Manage positions
          </ButtonLink>
        </div>
        {book.positions.length === 0 ? (
          <EmptyState title="No positions in this vehicle">Record what it holds on the Positions page.</EmptyState>
        ) : (
          <PositionsTable slug={slug} rows={book.positions} caption={`Positions in ${vehicle.name}`} />
        )}
      </section>

      <section className={hs.section} aria-labelledby="ledger-title">
        <div className={hs.sectionHead}>
          <div>
            <h2 id="ledger-title">Cash flow ledger</h2>
            <p>Investments, proceeds, management fees and fund expenses. A record only: RoundPath never moves money.</p>
          </div>
          <AddCashFlowButton context={ledgerContext} disabled={!canEdit} />
        </div>
        {book.flows.length === 0 ? (
          <EmptyState title="No ledger entries yet">
            Add investments as you make them (adding a position can record it for you), proceeds as they come back, and
            fees and expenses as the vehicle pays them.
          </EmptyState>
        ) : (
          <LedgerTable rows={book.flows} context={ledgerContext} canEdit={canEdit} />
        )}
      </section>
    </Stack>
  );
}

export default function FundPage({ params, searchParams }: PageProps<"/w/[slug]/portfolio/fund">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={4} />}>
      <Fund params={params} searchParams={searchParams} />
    </Suspense>
  );
}
