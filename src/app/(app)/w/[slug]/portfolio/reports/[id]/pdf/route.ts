import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { renderReportPdf } from "@/components/lp/ReportPdf";
import { recordAudit } from "@/lib/audit";
import { canView } from "@/lib/entitlements";
import { clientIp } from "@/lib/http";
import { reportFilename } from "@/lib/lp/figures";
import { findReport } from "@/lib/lp/reports";
import { AuthorizationError, authorizeWorkspace, type WorkspaceContext } from "@/lib/session";

const deny = (error: string, status: number) =>
  NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Downloads an LP letter or statement as PDF, rendered from its frozen text and figures.
 * Any member can download, also while the workspace is read-only. Every download is audited.
 */
export async function GET(_request: Request, context: RouteContext<"/w/[slug]/portfolio/reports/[id]/pdf">) {
  const { slug, id } = await context.params;
  if (!z.uuid().safeParse(id).success) return deny("This report doesn’t exist.", 404);

  let ctx: WorkspaceContext;
  try {
    ctx = await authorizeWorkspace(slug, { role: "viewer" });
  } catch (error) {
    if (error instanceof AuthorizationError) return deny(error.message, 403);
    throw error;
  }
  if (!canView(ctx.access, "lp_reporting")) return deny("LP reporting is part of Investor Fund. Choose a plan in Billing.", 403);

  const report = await findReport(ctx.workspace.id, id);
  if (!report) return deny("This report doesn’t exist.", 404);

  const bytes = await renderReportPdf({
    kind: report.kind,
    title: report.title,
    managerName: ctx.workspace.name,
    vehicleName: report.vehicleName,
    period: report.period,
    body: report.body,
    figures: report.figures,
    publishedAt: report.publishedAt,
  });

  const h = await headers();
  await recordAudit({
    workspaceId: ctx.workspace.id,
    actorType: "user",
    actorId: ctx.user.id,
    action: "lp_report.download",
    targetType: "lp_report",
    targetId: report.id,
    meta: { kind: report.kind, period: report.period, published: report.publishedAt != null },
    ip: clientIp(h),
    userAgent: h.get("user-agent"),
  });

  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${reportFilename(report.title)}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
