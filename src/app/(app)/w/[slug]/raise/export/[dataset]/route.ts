import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { renderRoundReportPdf } from "@/components/raise/dashboard/RoundReportPdf";
import { recordAudit } from "@/lib/audit";
import { canView } from "@/lib/entitlements";
import { isoDate } from "@/lib/format";
import { clientIp } from "@/lib/http";
import { exportFilename, isExportDataset } from "@/lib/raise/export-datasets";
import { buildCsvExport, loadRoundReport } from "@/lib/raise/exports";
import { AuthorizationError, authorizeWorkspace, type WorkspaceContext } from "@/lib/session";

const deny = (error: string, status: number) =>
  NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Downloads Raise CRM data: pipeline, outreach, tasks, submissions and deck views as CSV,
 * and the round report as PDF. Any member can export, including viewers, and exports keep
 * working while the workspace is read-only after a downgrade. Every export is audited.
 */
export async function GET(_request: Request, context: RouteContext<"/w/[slug]/raise/export/[dataset]">) {
  const { slug, dataset } = await context.params;
  if (!isExportDataset(dataset)) return deny("This export doesn’t exist.", 404);

  let ctx: WorkspaceContext;
  try {
    ctx = await authorizeWorkspace(slug, { role: "viewer" });
  } catch (error) {
    if (error instanceof AuthorizationError) return deny(error.message, 403);
    throw error;
  }
  if (ctx.workspace.kind !== "founder") return deny("This workspace has no raise data.", 404);
  if (!canView(ctx.access, "raise_crm")) return deny("Exports are part of Raise CRM. Choose a plan in Billing.", 403);

  const today = isoDate(new Date());
  let body: BodyInit;
  let contentType: string;
  if (dataset === "round-report.pdf") {
    const report = await loadRoundReport(ctx.workspace.id, today);
    if (!report) return deny("There is no open round to report on.", 404);
    body = new Uint8Array(await renderRoundReportPdf(report));
    contentType = "application/pdf";
  } else {
    // The byte order mark lets spreadsheet apps detect UTF-8.
    body = `﻿${await buildCsvExport(ctx.workspace.id, dataset)}`;
    contentType = "text/csv; charset=utf-8";
  }

  const h = await headers();
  await recordAudit({
    workspaceId: ctx.workspace.id,
    actorType: "user",
    actorId: ctx.user.id,
    action: "raise.export",
    meta: { dataset },
    ip: clientIp(h),
    userAgent: h.get("user-agent"),
  });

  return new Response(body, {
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${exportFilename(ctx.workspace.slug, dataset, today)}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
