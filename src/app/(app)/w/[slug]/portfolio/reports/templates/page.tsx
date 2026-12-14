import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { TemplateEditor } from "@/components/lp/TemplateEditor";
import fs from "@/components/portfolio/fund/fund.module.css";
import hs from "@/components/portfolio/positions/holdings.module.css";
import { PageHeader, Stack } from "@/components/ui/Layout";
import { ReadOnlyBanner } from "@/components/ui/SoftWall";
import { PageSkeleton } from "@/components/ui/States";
import { canView } from "@/lib/entitlements";
import { dateTime, isoDate } from "@/lib/format";
import { canEditLps } from "@/lib/lp/lps";
import { defaultPeriod } from "@/lib/lp/periods";
import { loadPeriodFigures, loadTemplates } from "@/lib/lp/reports";
import { REPORT_KINDS, REPORT_KIND_LABEL, isReportKind } from "@/lib/lp/template";
import { listVehicles } from "@/lib/portfolio/vehicles";
import { requireWorkspace } from "@/lib/session";

export const metadata: Metadata = { title: "Report templates" };

async function Templates({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: PageProps<"/w/[slug]/portfolio/reports/templates">["searchParams"] }) {
  const [{ slug }, raw] = await Promise.all([params, searchParams]);
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "investor" || !canView(ctx.access, "lp_reporting")) notFound();
  const kind = typeof raw.kind === "string" && isReportKind(raw.kind) ? raw.kind : "quarterly_letter";
  const today = isoDate(new Date());
  const period = defaultPeriod(today);
  const [templates, vehicles] = await Promise.all([loadTemplates(ctx.workspace.id), listVehicles(ctx.workspace.id)]);
  const first = vehicles[0];
  const figures = first ? await loadPeriodFigures(ctx, first.id, period, today) : null;
  const statement = figures?.built.statements[0];
  const preview =
    figures == null
      ? null
      : kind === "quarterly_letter"
        ? { figures: figures.built.letter, label: `${figures.vehicle.name}, ${period.label}` }
        : statement
          ? { figures: statement.figures, label: `${statement.lpName} in ${figures.vehicle.name}, ${period.label}` }
          : null;
  const template = templates[kind];

  return (
    <>
      <Link href={`/w/${slug}/portfolio/reports`} className={hs.back}>
        <span aria-hidden="true">←</span> LP reports
      </Link>
      <Stack>
        <PageHeader
          title="Report templates"
          description="Write the letter and the statement once; each quarter fills in the figures. The statement PDF always adds the capital account table."
        />
        <ReadOnlyBanner ctx={ctx} feature="lp_reporting" />
        <nav className={fs.tabs} aria-label="Templates">
          {REPORT_KINDS.map((k) => (
            <Link key={k} href={`/w/${slug}/portfolio/reports/templates?kind=${k}`} aria-current={k === kind ? "page" : undefined}>
              {REPORT_KIND_LABEL[k]}
            </Link>
          ))}
        </nav>
        <p className={hs.sub}>
          {template.saved
            ? `Last saved ${dateTime(template.updatedAt)}${template.updatedByName ? ` by ${template.updatedByName}` : ""}.`
            : "Using the default text. Save to make it yours."}
        </p>
        <TemplateEditor
          key={kind}
          slug={slug}
          kind={kind}
          initialBody={template.body}
          saved={template.saved}
          preview={preview}
          disabled={!canEditLps(ctx)}
        />
      </Stack>
    </>
  );
}

export default function TemplatesPage({ params, searchParams }: PageProps<"/w/[slug]/portfolio/reports/templates">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={2} />}>
      <Templates params={params} searchParams={searchParams} />
    </Suspense>
  );
}
