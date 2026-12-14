import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { DownloadLink } from "@/components/lp/DownloadLink";
import { LpWall } from "@/components/lp/LpWall";
import { GenerateForm, PeriodActions } from "@/components/lp/ReportControls";
import { ReportFilters } from "@/components/lp/ReportFilters";
import { SendLog } from "@/components/lp/SendLog";
import s from "@/components/lp/lp.module.css";
import hs from "@/components/portfolio/positions/holdings.module.css";
import { PendingRegion, UrlTransitionProvider } from "@/components/site/UrlTransition";
import { ButtonLink } from "@/components/ui/Button";
import { PageHeader, Pill, Stack } from "@/components/ui/Layout";
import { ReadOnlyBanner } from "@/components/ui/SoftWall";
import { EmptyState, PageSkeleton } from "@/components/ui/States";
import { canView } from "@/lib/entitlements";
import { dateTime, isoDate } from "@/lib/format";
import { canEditLps } from "@/lib/lp/lps";
import { defaultPeriod, parsePeriod, reportablePeriods } from "@/lib/lp/periods";
import { loadLpPreview } from "@/lib/lp/preview";
import { listReportPeriods, listReports, listSends, type ReportFilters as Filters, type ReportRow, type SendSummary } from "@/lib/lp/reports";
import { REPORT_KIND_LABEL, isReportKind } from "@/lib/lp/template";
import { loadHoldingsPreview } from "@/lib/portfolio/companies";
import { listVehicles } from "@/lib/portfolio/vehicles";
import { requireWorkspace } from "@/lib/session";

export const metadata: Metadata = { title: "LP reports" };

const TITLE = "LP reports";
const DESCRIPTION = "Quarterly letters and capital account statements, generated from your positions, KPIs and cash flows, archived and sent to LPs.";
const SEND_LOG_ROWS = 50;

function sendText(sends: SendSummary): string {
  if (sends.total === 0) return "Not sent";
  const parts = [`Sent to ${sends.sent}`];
  if (sends.queued > 0) parts.push(`${sends.queued} queued`);
  if (sends.failed > 0) parts.push(`${sends.failed} failed`);
  return `${parts.join(" · ")}${sends.lastAt ? ` · last ${dateTime(sends.lastAt)}` : ""}`;
}

function groupByQuarter(rows: ReportRow[]): { key: string; vehicleName: string; period: string; rows: ReportRow[] }[] {
  const groups = new Map<string, { key: string; vehicleName: string; period: string; rows: ReportRow[] }>();
  for (const row of rows) {
    const key = `${row.vehicleId}|${row.period}`;
    const group = groups.get(key) ?? { key, vehicleName: row.vehicleName, period: row.period, rows: [] };
    group.rows.push(row);
    groups.set(key, group);
  }
  return [...groups.values()];
}

async function Reports({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: PageProps<"/w/[slug]/portfolio/reports">["searchParams"] }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "investor") notFound();
  const workspaceId = ctx.workspace.id;
  const today = isoDate(new Date());

  if (!canView(ctx.access, "lp_reporting")) {
    const [preview, holdings] = await Promise.all([loadLpPreview(ctx, today), loadHoldingsPreview(workspaceId)]);
    return (
      <>
        <PageHeader title={TITLE} description={DESCRIPTION} />
        <LpWall
          ctx={ctx}
          title="Quarterly LP reporting in a few clicks"
          description="Generate each quarter’s letter and every LP’s capital account statement from your own figures, edit the template, keep a PDF archive and a send log."
          preview={preview}
          holdings={holdings}
        />
      </>
    );
  }

  const raw = await searchParams;
  const pick = (key: string) => (typeof raw[key] === "string" ? (raw[key] as string) : "");
  // A vehicle id that isn't a UUID can't match one: treat it as no selection rather than query with it.
  const vehicle = z.uuid().safeParse(pick("vehicle"));
  const current = { vehicle: vehicle.success ? vehicle.data : "", period: pick("period"), kind: pick("kind"), status: pick("status") };
  const filters: Filters = {
    vehicleId: current.vehicle || undefined,
    period: parsePeriod(current.period) ? current.period : undefined,
    kind: isReportKind(current.kind) ? current.kind : undefined,
    status: current.status === "draft" || current.status === "published" ? current.status : undefined,
  };
  const [vehicles, rows, periods, sends] = await Promise.all([
    listVehicles(workspaceId),
    listReports(workspaceId, filters),
    listReportPeriods(workspaceId),
    listSends(workspaceId, { limit: SEND_LOG_ROWS }),
  ]);
  const canEdit = canEditLps(ctx);
  const groups = groupByQuarter(rows);
  const filtered = Object.values(filters).some((v) => v != null);
  const generatable = reportablePeriods(today).map((p) => ({ id: p.id, label: p.label }));

  return (
    <Stack>
      <PageHeader
        title={TITLE}
        description={DESCRIPTION}
        actions={
          <>
            <ButtonLink href={`/w/${slug}/portfolio/reports/templates`} variant="secondary">
              Edit templates
            </ButtonLink>
            <ButtonLink href={`/w/${slug}/portfolio/lps`} variant="secondary">
              LPs
            </ButtonLink>
          </>
        }
      />
      <ReadOnlyBanner ctx={ctx} feature="lp_reporting" />

      <section className={hs.section} aria-labelledby="generate-title">
        <div className={hs.sectionHead}>
          <div>
            <h2 id="generate-title">Generate a quarter</h2>
            <p>
              One letter for the vehicle and one statement per LP with a commitment. Figures are frozen when you generate: the Fund page
              metrics as of the quarter end (or today, while the quarter runs), the LP ledger, and founder updates from the quarter.
            </p>
          </div>
        </div>
        {vehicles.length === 0 ? (
          <EmptyState title="Add a vehicle first" actions={<ButtonLink href={`/w/${slug}/portfolio/positions`}>Add a vehicle</ButtonLink>}>
            Reports are generated per vehicle.
          </EmptyState>
        ) : (
          <GenerateForm
            slug={slug}
            vehicles={vehicles.map((v) => ({ id: v.id, name: v.name }))}
            periods={generatable}
            defaultPeriod={defaultPeriod(today).id}
            disabled={!canEdit}
          />
        )}
      </section>

      <section className={hs.section} aria-labelledby="archive-title">
        <div className={hs.sectionHead}>
          <div>
            <h2 id="archive-title">Archive</h2>
            <p>Review drafts, publish them to the LP portal, then send. PDFs are rendered from the frozen figures on download.</p>
          </div>
        </div>
        <UrlTransitionProvider>
          <ReportFilters
            path={`/w/${slug}/portfolio/reports`}
            vehicles={vehicles.map((v) => ({ id: v.id, name: v.name }))}
            periods={periods.flatMap((id) => {
              const p = parsePeriod(id);
              return p ? [{ id: p.id, label: p.label }] : [];
            })}
            current={current}
            shown={rows.length}
          />
          <PendingRegion label="Reports">
            {groups.length === 0 ? (
              <EmptyState title={filtered ? "No reports match these filters" : "No reports yet"}>
                {filtered ? "Clear a filter to see more." : "Generate a quarter above: the drafts appear here for review."}
              </EmptyState>
            ) : (
              <Stack>
                {groups.map((group) => {
                  const periodLabel = parsePeriod(group.period)?.label ?? group.period;
                  const name = `${group.vehicleName}, ${periodLabel}`;
                  return (
                    <section key={group.key} className={hs.section} aria-label={name}>
                      <div className={hs.sectionHead}>
                        <h3 className={s.subhead}>{name}</h3>
                        <PeriodActions
                          slug={slug}
                          name={name}
                          draftIds={group.rows.filter((r) => !r.publishedAt).map((r) => r.id)}
                          publishedIds={group.rows.filter((r) => r.publishedAt).map((r) => r.id)}
                          disabled={!canEdit}
                        />
                      </div>
                      <ul className={s.docs}>
                        {group.rows.map((r) => (
                          <li key={r.id}>
                            <span>
                              <Link href={`/w/${slug}/portfolio/reports/${r.id}`}>
                                <b>{r.kind === "quarterly_letter" ? REPORT_KIND_LABEL.quarterly_letter : r.lpName ?? r.title}</b>
                              </Link>
                              <span className={hs.sub}>
                                {r.kind === "capital_account" ? `${REPORT_KIND_LABEL.capital_account} · ` : ""}
                                {r.publishedAt ? sendText(r.sends) : "Draft, not visible to LPs"}
                              </span>
                            </span>
                            <span className={hs.rowActions}>
                              <Pill tone={r.publishedAt ? "ok" : "neutral"}>{r.publishedAt ? "Published" : "Draft"}</Pill>
                              <DownloadLink
                                href={`/w/${slug}/portfolio/reports/${r.id}/pdf`}
                                label="PDF"
                                accessibleName={`Download ${r.title} as PDF`}
                              />
                            </span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  );
                })}
              </Stack>
            )}
          </PendingRegion>
        </UrlTransitionProvider>
      </section>

      <section className={hs.section} aria-labelledby="sends-title">
        <div className={hs.sectionHead}>
          <div>
            <h2 id="sends-title">Send log</h2>
            <p>The latest {SEND_LOG_ROWS} sends. Each LP gets one email with a link to their documents in the portal.</p>
          </div>
        </div>
        {sends.length === 0 ? (
          <EmptyState title="Nothing sent yet">Publish a quarter, then send it to your LPs from the archive.</EmptyState>
        ) : (
          <SendLog slug={slug} rows={sends} showReport caption="Send log" />
        )}
      </section>
    </Stack>
  );
}

export default function ReportsPage({ params, searchParams }: PageProps<"/w/[slug]/portfolio/reports">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={4} />}>
      <Reports params={params} searchParams={searchParams} />
    </Suspense>
  );
}
