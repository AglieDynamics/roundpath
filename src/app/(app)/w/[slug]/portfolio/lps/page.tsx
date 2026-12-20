import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AccountsTable } from "@/components/lp/AccountsTable";
import { ComplianceNote } from "@/components/lp/ComplianceNote";
import { FlowTable } from "@/components/lp/FlowTable";
import { LpFormButton } from "@/components/lp/LpForms";
import { LpWall } from "@/components/lp/LpWall";
import fs from "@/components/portfolio/fund/fund.module.css";
import hs from "@/components/portfolio/positions/holdings.module.css";
import { ButtonLink } from "@/components/ui/Button";
import { Kpis, PageHeader, Stack } from "@/components/ui/Layout";
import { ReadOnlyBanner } from "@/components/ui/SoftWall";
import { EmptyState, PageSkeleton } from "@/components/ui/States";
import { canView } from "@/lib/entitlements";
import { date, isoDate, money, percent } from "@/lib/format";
import { canEditLps, listLpFlows, listLps, loadVehicleAccounts } from "@/lib/lp/lps";
import { loadLpPreview } from "@/lib/lp/preview";
import { MONEY_NOTE } from "@/lib/lp/rules";
import { loadHoldingsPreview } from "@/lib/portfolio/companies";
import { requireWorkspace } from "@/lib/session";

export const metadata: Metadata = { title: "LPs" };

const TITLE = "LPs";
const DESCRIPTION = "Commitments, capital calls, distributions and each LP’s capital account per vehicle, with portal access.";

async function Lps({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: PageProps<"/w/[slug]/portfolio/lps">["searchParams"] }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "investor") notFound();
  const workspaceId = ctx.workspace.id;
  const now = new Date();
  const today = isoDate(now);

  if (!canView(ctx.access, "lp_reporting")) {
    const [preview, holdings] = await Promise.all([loadLpPreview(ctx, today), loadHoldingsPreview(workspaceId)]);
    return (
      <>
        <PageHeader title={TITLE} description={DESCRIPTION} />
        <LpWall
          ctx={ctx}
          title="Capital accounts your LPs can open themselves"
          description="Record commitments, capital calls and distributions per LP, send the notices, and give each LP a portal with their own capital account, statements and letters."
          preview={preview}
          holdings={holdings}
        />
      </>
    );
  }

  const [accounts, lpList, flows, raw] = await Promise.all([
    loadVehicleAccounts(workspaceId, today),
    listLps(workspaceId, now),
    listLpFlows(workspaceId),
    searchParams,
  ]);
  const canEdit = canEditLps(ctx);
  const addLp = <LpFormButton slug={slug} lp={null} disabled={!canEdit} />;

  if (accounts.length === 0) {
    return (
      <Stack>
        <PageHeader title={TITLE} description={DESCRIPTION} />
        <ReadOnlyBanner ctx={ctx} feature="lp_reporting" />
        <EmptyState title="Add a vehicle first" actions={<ButtonLink href={`/w/${slug}/portfolio/positions`}>Add a vehicle</ButtonLink>}>
          LPs commit to a vehicle: the fund, SPV or syndicate you invest through. Add one on the Positions page, then come back to add
          your LPs.
        </EmptyState>
      </Stack>
    );
  }

  const requested = typeof raw.vehicle === "string" ? raw.vehicle : "";
  const selected = accounts.find((a) => a.vehicle.id === requested) ?? accounts[0]!;
  const { vehicle } = selected;
  const currencies = new Map(accounts.map((a) => [a.vehicle.id, a.vehicle.currency]));
  const portal = new Map(lpList.map((lp) => [lp.id, lp.portal]));
  const committed = new Set(selected.rows.map((r) => r.lpId));
  const uncommitted = lpList.filter((lp) => !committed.has(lp.id));
  const vehicleFlows = flows.filter((f) => f.vehicleId === vehicle.id);
  const record = (kind: "capital_call" | "distribution") => `/w/${slug}/portfolio/lps/record?kind=${kind}&vehicle=${vehicle.id}`;
  const { totals } = selected;

  return (
    <Stack>
      <PageHeader
        title={TITLE}
        description={DESCRIPTION}
        actions={
          <>
            {addLp}
            <ButtonLink href={`/w/${slug}/portfolio/reports`} variant="secondary">
              Reports
            </ButtonLink>
          </>
        }
      />
      <ReadOnlyBanner ctx={ctx} feature="lp_reporting" />

      {accounts.length > 1 ? (
        <nav className={fs.tabs} aria-label="Vehicles">
          {accounts.map((a) => (
            <Link
              key={a.vehicle.id}
              href={`/w/${slug}/portfolio/lps?vehicle=${a.vehicle.id}`}
              aria-current={a.vehicle.id === vehicle.id ? "page" : undefined}
            >
              {a.vehicle.name}
            </Link>
          ))}
        </nav>
      ) : null}

      <section className={hs.section} aria-labelledby="accounts-title">
        <div className={hs.sectionHead}>
          <div>
            <h2 id="accounts-title">Capital accounts: {vehicle.name}</h2>
            <p>
              As of {date(today)}, in {vehicle.currency}. NAV comes from the Fund page and is shared pro rata to paid-in capital.
            </p>
          </div>
        </div>
        <Kpis
          items={[
            { label: "Committed", value: money(totals.commitment, vehicle.currency) },
            {
              label: totals.commitment > 0 ? `Called (${percent(totals.called / totals.commitment, { ratio: true })})` : "Called",
              value: money(totals.called, vehicle.currency),
            },
            { label: "Paid in", value: money(totals.paidIn, vehicle.currency) },
            { label: "Distributed", value: money(totals.distributed, vehicle.currency) },
            { label: "Unfunded", value: money(totals.unfunded, vehicle.currency) },
            { label: "Net asset value", value: money(selected.nav, vehicle.currency) },
          ]}
        />
        {selected.rows.length === 0 ? (
          <EmptyState title={`No commitments to ${vehicle.name} yet`} actions={lpList.length === 0 ? addLp : undefined}>
            {lpList.length === 0
              ? "Add your LPs, then record what each committed. Their capital accounts build from there."
              : "Open an LP below and add their commitment to this vehicle."}
          </EmptyState>
        ) : (
          <AccountsTable slug={slug} accounts={selected} portal={portal} />
        )}
      </section>

      <section className={hs.section} aria-labelledby="flows-title">
        <div className={hs.sectionHead}>
          <div>
            <h2 id="flows-title">Calls and distributions</h2>
            <p>
              {selected.pending.calls} outstanding {selected.pending.calls === 1 ? "call" : "calls"} and {selected.pending.distributions}{" "}
              declared {selected.pending.distributions === 1 ? "distribution" : "distributions"} in {vehicle.name}.
            </p>
          </div>
          {canEdit && selected.rows.length > 0 ? (
            <div className={hs.rowActions}>
              <ButtonLink href={record("capital_call")} size="small">
                Record capital call
              </ButtonLink>
              <ButtonLink href={record("distribution")} size="small" variant="secondary">
                Record distribution
              </ButtonLink>
            </div>
          ) : null}
        </div>
        <ComplianceNote>{MONEY_NOTE}</ComplianceNote>
        {vehicleFlows.length === 0 ? (
          <EmptyState title="No calls or distributions yet">
            Record a capital call across your LPs pro rata to their commitments, or for one LP, and send each of them the notice.
          </EmptyState>
        ) : (
          <FlowTable
            slug={slug}
            rows={vehicleFlows}
            currency={(vehicleId) => currencies.get(vehicleId) ?? vehicle.currency}
            canEdit={canEdit}
            showLp
            today={today}
            caption={`Calls and distributions in ${vehicle.name}`}
          />
        )}
      </section>

      {uncommitted.length > 0 ? (
        <section className={hs.section} aria-labelledby="other-title">
          <div className={hs.sectionHead}>
            <div>
              <h2 id="other-title">Not in {vehicle.name}</h2>
              <p>LPs without a commitment to this vehicle. Open one to add a commitment.</p>
            </div>
          </div>
          <ul className={hs.history}>
            {uncommitted.map((lp) => (
              <li key={lp.id}>
                <Link href={`/w/${slug}/portfolio/lps/${lp.id}`}>{lp.name}</Link>
                <span className={hs.sub}>{lp.email}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </Stack>
  );
}

export default function LpsPage({ params, searchParams }: PageProps<"/w/[slug]/portfolio/lps">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={4} />}>
      <Lps params={params} searchParams={searchParams} />
    </Suspense>
  );
}
