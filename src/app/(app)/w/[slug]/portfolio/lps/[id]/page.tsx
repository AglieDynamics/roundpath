import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { CapitalAccountCard } from "@/components/lp/CapitalAccountCard";
import { ComplianceNote } from "@/components/lp/ComplianceNote";
import { FlowTable } from "@/components/lp/FlowTable";
import { AddCommitmentButton, CommitmentActions, DeleteLpButton, LpFormButton, PortalAccess } from "@/components/lp/LpForms";
import s from "@/components/lp/lp.module.css";
import { PORTAL_TONE } from "@/components/lp/tones";
import hs from "@/components/portfolio/positions/holdings.module.css";
import { ButtonLink } from "@/components/ui/Button";
import { PageHeader, Pill, Stack } from "@/components/ui/Layout";
import { ReadOnlyBanner } from "@/components/ui/SoftWall";
import { EmptyState, PageSkeleton } from "@/components/ui/States";
import { canView } from "@/lib/entitlements";
import { date, dateTime, isoDate } from "@/lib/format";
import { canEditLps, findLp, listLpFlows, loadVehicleAccounts } from "@/lib/lp/lps";
import { listReports } from "@/lib/lp/reports";
import { INVITE_TTL_DAYS, LP_KIND_LABEL, MONEY_NOTE, PORTAL_STATE_LABEL, inviteExpiresAt } from "@/lib/lp/rules";
import { requireWorkspace } from "@/lib/session";

export const metadata: Metadata = { title: "LP" };

async function LpPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "investor") notFound();
  if (!canView(ctx.access, "lp_reporting") || !z.uuid().safeParse(id).success) notFound();
  const workspaceId = ctx.workspace.id;
  const now = new Date();
  const today = isoDate(now);
  const lp = await findLp(workspaceId, id, now);
  if (!lp) notFound();

  const [accounts, flows, statements] = await Promise.all([
    loadVehicleAccounts(workspaceId, today),
    listLpFlows(workspaceId, { lpId: lp.id }),
    listReports(workspaceId, { lpId: lp.id }),
  ]);
  const canEdit = canEditLps(ctx);
  const mine = accounts.flatMap((a) => {
    const row = a.rows.find((r) => r.lpId === lp.id);
    return row ? [{ vehicle: a.vehicle, row }] : [];
  });
  const committedTo = new Set(mine.map((m) => m.vehicle.id));
  const open = accounts.filter((a) => !committedTo.has(a.vehicle.id)).map((a) => a.vehicle);
  const currencies = new Map(accounts.map((a) => [a.vehicle.id, a.vehicle.currency]));

  const portalDetail =
    lp.portal === "active"
      ? `${lp.portalUserName ?? lp.name} signs in with ${lp.email} and sees only their own capital account, statements, letters and notices.`
      : lp.portal === "invited" && lp.invitedAt
        ? `Invited ${dateTime(lp.invitedAt)}. The link works until ${dateTime(inviteExpiresAt(lp.invitedAt))}.`
        : lp.portal === "expired"
          ? `The invite sent ${dateTime(lp.invitedAt)} expired after ${INVITE_TTL_DAYS} days. Send a new one.`
          : "Invite them to see their own capital account, statements and letters. They sign in or create a RoundPath account with this email.";

  return (
    <>
      <Link href={`/w/${slug}/portfolio/lps`} className={hs.back}>
        <span aria-hidden="true">←</span> LPs
      </Link>
      <Stack>
        <PageHeader
          title={lp.name}
          description={`${LP_KIND_LABEL[lp.kind]} · ${lp.email}`}
          actions={
            <>
              <LpFormButton slug={slug} lp={{ id: lp.id, name: lp.name, email: lp.email, kind: lp.kind }} disabled={!canEdit} variant="secondary" />
              <DeleteLpButton slug={slug} lp={{ id: lp.id, name: lp.name }} disabled={!canEdit} />
            </>
          }
        />
        <ReadOnlyBanner ctx={ctx} feature="lp_reporting" />

        <section className={hs.section} aria-labelledby="portal-title">
          <div className={hs.sectionHead}>
            <div>
              <h2 id="portal-title">
                LP portal <Pill tone={PORTAL_TONE[lp.portal]}>{PORTAL_STATE_LABEL[lp.portal]}</Pill>
              </h2>
              <p>{portalDetail}</p>
            </div>
          </div>
          <PortalAccess slug={slug} lp={{ id: lp.id, name: lp.name, email: lp.email }} state={lp.portal} disabled={!canEdit} />
        </section>

        <section className={hs.section} aria-labelledby="accounts-title">
          <div className={hs.sectionHead}>
            <div>
              <h2 id="accounts-title">Commitments and capital accounts</h2>
              <p>As of {date(today)}. NAV comes from the Fund page and is shared pro rata to paid-in capital.</p>
            </div>
            <AddCommitmentButton slug={slug} lpId={lp.id} vehicles={open} disabled={!canEdit} />
          </div>
          {mine.length === 0 ? (
            <EmptyState title="No commitments yet">
              Add what {lp.name} committed to each vehicle. Capital calls are split pro rata to commitments.
            </EmptyState>
          ) : (
            mine.map(({ vehicle, row }) => (
              <CapitalAccountCard
                key={vehicle.id}
                title={vehicle.name}
                subtitle={`Committed ${date(row.commitment.committedOn)} · ${vehicle.currency}`}
                currency={vehicle.currency}
                account={row.account}
                nav={{ navShare: row.navShare, ratio: row.navRatio, tvpi: row.multiples.tvpi, dpi: row.multiples.dpi, source: `as of ${date(today)}` }}
                actions={
                  <span className={hs.rowActions}>
                    {canEdit ? (
                      <ButtonLink href={`/w/${slug}/portfolio/lps/record?kind=capital_call&vehicle=${vehicle.id}&lp=${lp.id}`} size="small" variant="secondary">
                        Record call
                      </ButtonLink>
                    ) : null}
                    <CommitmentActions
                      slug={slug}
                      lpId={lp.id}
                      disabled={!canEdit}
                      commitment={{
                        id: row.commitment.id,
                        vehicleName: vehicle.name,
                        currency: vehicle.currency,
                        amount: row.commitment.amount,
                        committedOn: row.commitment.committedOn,
                      }}
                    />
                  </span>
                }
              />
            ))
          )}
        </section>

        <section className={hs.section} aria-labelledby="ledger-title">
          <div className={hs.sectionHead}>
            <h2 id="ledger-title">Calls and distributions</h2>
          </div>
          <ComplianceNote>{MONEY_NOTE}</ComplianceNote>
          {flows.length === 0 ? (
            <EmptyState title="Nothing recorded yet">Capital calls and distributions for {lp.name} appear here once recorded.</EmptyState>
          ) : (
            <FlowTable
              slug={slug}
              rows={flows}
              currency={(vehicleId) => currencies.get(vehicleId) ?? "EUR"}
              canEdit={canEdit}
              showLp={false}
              today={today}
              caption={`Calls and distributions for ${lp.name}`}
            />
          )}
        </section>

        <section className={hs.section} aria-labelledby="statements-title">
          <div className={hs.sectionHead}>
            <h2 id="statements-title">Capital account statements</h2>
          </div>
          {statements.length === 0 ? (
            <EmptyState title="No statements yet" actions={<ButtonLink href={`/w/${slug}/portfolio/reports`} variant="secondary">Generate reports</ButtonLink>}>
              Generate a quarter on the Reports page to freeze {lp.name}’s statement.
            </EmptyState>
          ) : (
            <ul className={s.docs}>
              {statements.map((r) => (
                <li key={r.id}>
                  <span>
                    <Link href={`/w/${slug}/portfolio/reports/${r.id}`}>
                      <b>{r.title}</b>
                    </Link>
                    <span className={hs.sub}>{r.publishedAt ? `Published ${date(r.publishedAt)}` : "Draft"}</span>
                  </span>
                  <Pill tone={r.publishedAt ? "ok" : "neutral"}>{r.publishedAt ? "Published" : "Draft"}</Pill>
                </li>
              ))}
            </ul>
          )}
        </section>
      </Stack>
    </>
  );
}

export default function LpDetailPage({ params }: PageProps<"/w/[slug]/portfolio/lps/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={4} />}>
      <LpPage params={params} />
    </Suspense>
  );
}
