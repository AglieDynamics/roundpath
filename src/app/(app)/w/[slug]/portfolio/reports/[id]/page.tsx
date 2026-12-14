import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { DownloadLink } from "@/components/lp/DownloadLink";
import { FigureTable } from "@/components/lp/FigureTable";
import { ReportActions } from "@/components/lp/ReportControls";
import { ReportBlocks } from "@/components/lp/ReportBlocks";
import { SendLog } from "@/components/lp/SendLog";
import s from "@/components/lp/lp.module.css";
import hs from "@/components/portfolio/positions/holdings.module.css";
import { PageHeader, Pill, Stack } from "@/components/ui/Layout";
import { ReadOnlyBanner } from "@/components/ui/SoftWall";
import { EmptyState, PageSkeleton } from "@/components/ui/States";
import { canView } from "@/lib/entitlements";
import { date } from "@/lib/format";
import { canEditLps } from "@/lib/lp/lps";
import { parsePeriod } from "@/lib/lp/periods";
import { findReport, listSends } from "@/lib/lp/reports";
import { REPORT_KIND_LABEL, toBlocks } from "@/lib/lp/template";
import { requireWorkspace } from "@/lib/session";

export const metadata: Metadata = { title: "LP report" };

async function Report({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "investor" || !canView(ctx.access, "lp_reporting") || !z.uuid().safeParse(id).success) notFound();
  const workspaceId = ctx.workspace.id;
  const report = await findReport(workspaceId, id);
  if (!report) notFound();
  const sends = await listSends(workspaceId, { reportId: report.id });
  const canEdit = canEditLps(ctx);
  const periodLabel = parsePeriod(report.period)?.label ?? report.period;
  const asOf = typeof report.figures.as_of === "string" ? report.figures.as_of : null;
  const recipients = report.lpName ?? `every LP in ${report.vehicleName}`;

  return (
    <>
      <Link href={`/w/${slug}/portfolio/reports?vehicle=${report.vehicleId}&period=${report.period}`} className={hs.back}>
        <span aria-hidden="true">←</span> LP reports
      </Link>
      <Stack>
        <PageHeader
          title={report.title}
          description={
            <>
              {REPORT_KIND_LABEL[report.kind]} · {report.vehicleName} · {periodLabel}
              {asOf ? ` · figures as of ${date(asOf)}` : ""}{" "}
              <Pill tone={report.publishedAt ? "ok" : "neutral"}>{report.publishedAt ? `Published ${date(report.publishedAt)}` : "Draft"}</Pill>
            </>
          }
          actions={
            <>
              <DownloadLink href={`/w/${slug}/portfolio/reports/${report.id}/pdf`} label="Download PDF" accessibleName={`Download ${report.title} as PDF`} />
              <ReportActions slug={slug} reportId={report.id} published={report.publishedAt != null} recipients={recipients} disabled={!canEdit} />
            </>
          }
        />
        <ReadOnlyBanner ctx={ctx} feature="lp_reporting" />

        <div className={s.reportGrid}>
          <section className={hs.section} aria-labelledby="text-title">
            <div className={hs.sectionHead}>
              <div>
                <h2 id="text-title">{report.publishedAt ? "As published" : "Draft"}</h2>
                <p>
                  {report.publishedAt
                    ? `Visible to ${recipients} in the LP portal.`
                    : "Not visible to LPs until published. Generate the quarter again to pick up template or ledger changes."}
                </p>
              </div>
            </div>
            <div className={s.paper}>
              <ReportBlocks blocks={toBlocks(report.body)} label={report.title} />
            </div>
          </section>
          <section className={hs.section} aria-labelledby="figures-title">
            <div className={hs.sectionHead}>
              <div>
                <h2 id="figures-title">{report.kind === "capital_account" ? "Capital account" : "Key figures"}</h2>
                <p>Frozen when generated. Fund metrics trace to the Fund page; LP figures to the LP ledger.</p>
              </div>
            </div>
            <FigureTable kind={report.kind} figures={report.figures} />
          </section>
        </div>

        <section className={hs.section} aria-labelledby="log-title">
          <div className={hs.sectionHead}>
            <h2 id="log-title">Send log</h2>
          </div>
          {sends.length === 0 ? (
            <EmptyState title="Not sent yet">
              {report.publishedAt ? `Send it to ${recipients} with the button above.` : "Publish the report, then send it."}
            </EmptyState>
          ) : (
            <SendLog slug={slug} rows={sends} showReport={false} caption={`Send log for ${report.title}`} />
          )}
        </section>
      </Stack>
    </>
  );
}

export default function ReportPage({ params }: PageProps<"/w/[slug]/portfolio/reports/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={3} />}>
      <Report params={params} />
    </Suspense>
  );
}
