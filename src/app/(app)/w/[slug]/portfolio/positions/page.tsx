import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { DialogButton } from "@/components/portfolio/positions/DialogButton";
import { HoldingsPreview } from "@/components/portfolio/positions/HoldingsPreview";
import { AddPositionButton } from "@/components/portfolio/positions/PositionForm";
import { PositionFilters, type PositionFilterValues } from "@/components/portfolio/positions/PositionFilters";
import { PositionsTable } from "@/components/portfolio/positions/PositionsTable";
import { NewVehicleButton } from "@/components/portfolio/positions/VehicleForm";
import { VehicleCards, VehiclesSection } from "@/components/portfolio/positions/VehiclesSection";
import { PendingRegion, UrlTransitionProvider } from "@/components/site/UrlTransition";
import { ButtonLink } from "@/components/ui/Button";
import { Kpis, PageHeader, Stack } from "@/components/ui/Layout";
import { ReadOnlyBanner, SoftWall } from "@/components/ui/SoftWall";
import { EmptyState, PageSkeleton } from "@/components/ui/States";
import { canUse, canView } from "@/lib/entitlements";
import { integer } from "@/lib/format";
import { listCompanies, loadHoldingsPreview } from "@/lib/portfolio/companies";
import { canEditHoldings, countCountedPositions, listPositions, type PositionRow } from "@/lib/portfolio/positions";
import {
  INSTRUMENTS,
  POSITION_STATUSES,
  isConvertible,
  positionLimitReached,
} from "@/lib/portfolio/positions-rules";
import { listVehicles } from "@/lib/portfolio/vehicles";
import { requireWorkspace } from "@/lib/session";

export const metadata: Metadata = { title: "Positions" };

const TITLE = "Positions";
const DESCRIPTION = "Every holding across your vehicles: cost, ownership and the latest mark, with SAFE and note conversion.";

type SearchParams = PageProps<"/w/[slug]/portfolio/positions">["searchParams"];

function one(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : "";
}

/** Keeps only filter values that name a real vehicle, status or instrument. */
function readFilters(raw: Awaited<SearchParams>, vehicleIds: string[]): PositionFilterValues {
  const vehicle = one(raw.vehicle);
  const status = one(raw.status);
  const instrument = one(raw.instrument);
  return {
    vehicle: vehicleIds.includes(vehicle) ? vehicle : "",
    status: (POSITION_STATUSES as readonly string[]).includes(status) ? status : "",
    instrument: (INSTRUMENTS as readonly string[]).includes(instrument) ? instrument : "",
  };
}

function applyFilters(rows: PositionRow[], f: PositionFilterValues): PositionRow[] {
  return rows.filter(
    (p) => (!f.vehicle || p.vehicleId === f.vehicle) && (!f.status || p.status === f.status) && (!f.instrument || p.instrument === f.instrument),
  );
}

async function Positions({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: SearchParams }) {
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
          title="Every holding, cost and mark in one table"
          description="Record positions across your vehicles in any currency, keep a full mark history, and convert SAFEs and notes on the next priced round."
          preview={<HoldingsPreview preview={preview} columns={["Instrument", "Cost", "Ownership", "Latest mark"]} />}
        />
      </>
    );
  }

  const [vehicles, positions, companies, counted, raw] = await Promise.all([
    listVehicles(workspaceId),
    listPositions(workspaceId),
    listCompanies(workspaceId),
    countCountedPositions(workspaceId),
    searchParams,
  ]);
  const canEdit = canEditHoldings(ctx);
  const limit = ctx.access.limits.positions;
  const atLimit = positionLimitReached(counted, limit);
  const vehicleOptions = vehicles.map((v) => ({ id: v.id, name: v.name, currency: v.currency }));
  const companyOptions = companies.map((c) => ({ id: c.id, name: c.name }));
  const filters = readFilters(raw, vehicles.map((v) => v.id));
  const shown = applyFilters(positions, filters);
  const ready = vehicles.length > 0 && companies.length > 0;

  const add = !ready ? null : atLimit ? (
    <DialogButton label="Add position" title="Position limit reached" variant="primary" disabled={!canEdit}>
      <SoftWall
        ctx={ctx}
        feature="multi_vehicle"
        title={`You hold ${integer(counted)} of ${integer(limit)} positions`}
        description="Investor Pro records up to 50 positions. Investor Fund has no limit, with several funds and vehicles."
        preview={<PositionsTable slug={slug} rows={positions.slice(0, 5)} caption="Your latest positions" />}
      />
    </DialogButton>
  ) : (
    <AddPositionButton slug={slug} vehicles={vehicleOptions} companies={companyOptions} disabled={!canEdit} />
  );

  const multiVehicleWall = canUse(ctx.access, "multi_vehicle") ? null : (
    <SoftWall
      ctx={ctx}
      feature="multi_vehicle"
      title="Run several funds and vehicles"
      description="Investor Pro holds one vehicle. Investor Fund adds funds, SPVs and syndicates side by side, each with its own metrics."
      preview={<VehicleCards vehicles={vehicles} />}
    />
  );

  return (
    <Stack>
      <PageHeader title={TITLE} description={DESCRIPTION} actions={add} />
      <ReadOnlyBanner ctx={ctx} feature="portfolio" />

      {vehicles.length === 0 ? (
        <EmptyState title="Add your first vehicle" actions={<NewVehicleButton slug={slug} disabled={!canEdit} variant="primary" />}>
          A vehicle is the fund, SPV, syndicate or personal book you invest through. Positions, the ledger and fund metrics
          belong to a vehicle.
        </EmptyState>
      ) : companies.length === 0 ? (
        <EmptyState
          title="Add a company to hold"
          actions={<ButtonLink href={`/w/${slug}/portfolio/companies`}>Go to companies</ButtonLink>}
        >
          Positions belong to a portfolio company. Add the company first, then record what you hold in it.
        </EmptyState>
      ) : (
        <>
          <Kpis
            items={[
              {
                label: Number.isFinite(limit) ? `Positions of ${integer(limit)} on your plan` : "Positions",
                value: integer(counted),
              },
              { label: "Active", value: integer(positions.filter((p) => p.status === "active").length) },
              {
                label: "SAFEs and notes to convert",
                value: integer(positions.filter((p) => p.status === "active" && isConvertible(p.instrument)).length),
              },
              {
                label: "Active, never marked",
                value: integer(positions.filter((p) => p.status === "active" && p.marks.length === 0).length),
              },
            ]}
          />
          {positions.length === 0 ? (
            <EmptyState title="No positions yet" actions={add}>
              Record what you hold: instrument, cost, ownership and terms. Then add marks as the company raises or you
              revalue it.
            </EmptyState>
          ) : (
            <UrlTransitionProvider>
              <PositionFilters
                path={`/w/${slug}/portfolio/positions`}
                vehicles={vehicles}
                current={filters}
                shown={shown.length}
                total={positions.length}
              />
              <PendingRegion label="Positions">
                {shown.length === 0 ? (
                  <EmptyState title="No positions match these filters">Change or clear a filter to see more.</EmptyState>
                ) : (
                  <PositionsTable
                    slug={slug}
                    rows={shown}
                    caption="Positions"
                    edit={{ slug, vehicles: vehicleOptions, companies: companyOptions, canEdit }}
                  />
                )}
              </PendingRegion>
            </UrlTransitionProvider>
          )}
        </>
      )}

      {vehicles.length > 0 ? (
        <VehiclesSection slug={slug} vehicles={vehicles} canEdit={canEdit} multiVehicleWall={multiVehicleWall} />
      ) : null}
    </Stack>
  );
}

export default function PositionsPage({ params, searchParams }: PageProps<"/w/[slug]/portfolio/positions">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={3} />}>
      <Positions params={params} searchParams={searchParams} />
    </Suspense>
  );
}
