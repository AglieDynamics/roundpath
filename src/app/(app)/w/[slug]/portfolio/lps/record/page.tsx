import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ComplianceNote } from "@/components/lp/ComplianceNote";
import { FlowForm, type FlowFormVehicle } from "@/components/lp/FlowForm";
import hs from "@/components/portfolio/positions/holdings.module.css";
import { ButtonLink } from "@/components/ui/Button";
import { PageHeader, Stack } from "@/components/ui/Layout";
import { Alert, EmptyState, PageSkeleton } from "@/components/ui/States";
import { canView } from "@/lib/entitlements";
import { isoDate } from "@/lib/format";
import { callableAmount, isLpFlowKind } from "@/lib/lp/capital-account";
import { canEditLps, loadVehicleAccounts } from "@/lib/lp/lps";
import { LP_FLOW_LABEL, MONEY_NOTE } from "@/lib/lp/rules";
import { requireWorkspace } from "@/lib/session";

export const metadata: Metadata = { title: "Record a call or distribution" };

/** Days until a new call is due, by default. */
const DEFAULT_DUE_DAYS = 10;
const DAY_MS = 86_400_000;

async function Record({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: PageProps<"/w/[slug]/portfolio/lps/record">["searchParams"] }) {
  const [{ slug }, raw] = await Promise.all([params, searchParams]);
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "investor" || !canView(ctx.access, "lp_reporting")) notFound();
  const kind = typeof raw.kind === "string" && isLpFlowKind(raw.kind) ? raw.kind : "capital_call";
  const now = new Date();
  const today = isoDate(now);
  const accounts = await loadVehicleAccounts(ctx.workspace.id, today);
  const back = `/w/${slug}/portfolio/lps`;

  const vehicles: FlowFormVehicle[] = accounts.map((a) => ({
    id: a.vehicle.id,
    name: a.vehicle.name,
    currency: a.vehicle.currency,
    lps: a.rows.map((r) => ({
      lpId: r.lpId,
      name: r.lpName,
      commitment: r.account.commitment,
      paidIn: r.account.paidIn,
      callable: callableAmount(r.account),
    })),
  }));
  const requestedVehicle = typeof raw.vehicle === "string" ? raw.vehicle : "";
  const vehicle = vehicles.find((v) => v.id === requestedVehicle) ?? vehicles[0];
  const requestedLp = typeof raw.lp === "string" ? raw.lp : "";
  const onlyLp = vehicle?.lps.find((lp) => lp.lpId === requestedLp) ?? null;
  const title = `Record ${LP_FLOW_LABEL[kind].toLowerCase()}${onlyLp ? ` for ${onlyLp.name}` : ""}`;

  return (
    <>
      <Link href={vehicle ? `${back}?vehicle=${vehicle.id}` : back} className={hs.back}>
        <span aria-hidden="true">←</span> LPs
      </Link>
      <Stack>
        <PageHeader
          title={title}
          description={
            kind === "capital_call"
              ? "One ledger row per LP, outstanding until you mark it received. Calls can’t take an LP past their commitment."
              : "One ledger row per LP, declared until you mark it paid."
          }
        />
        <ComplianceNote>{MONEY_NOTE}</ComplianceNote>
        {!canEditLps(ctx) ? (
          <Alert tone="warn">You can view LPs, but recording calls and distributions needs member access on a plan with LP reporting.</Alert>
        ) : !vehicle ? (
          <EmptyState
            title="Add a vehicle first"
            actions={<ButtonLink href={`/w/${slug}/portfolio/positions#vehicles`}>Open Positions</ButtonLink>}
          >
            Calls and distributions are recorded against LP commitments to a vehicle. Add the vehicle on the Positions page.
          </EmptyState>
        ) : (
          <FlowForm
            slug={slug}
            kind={kind}
            vehicles={vehicles}
            defaultVehicleId={vehicle.id}
            onlyLpId={onlyLp?.lpId ?? null}
            today={today}
            defaultDue={isoDate(new Date(now.getTime() + DEFAULT_DUE_DAYS * DAY_MS))}
          />
        )}
      </Stack>
    </>
  );
}

export default function RecordFlowPage({ params, searchParams }: PageProps<"/w/[slug]/portfolio/lps/record">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={3} />}>
      <Record params={params} searchParams={searchParams} />
    </Suspense>
  );
}
