import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { renderReportPdf } from "@/components/lp/ReportPdf";
import { recordAudit } from "@/lib/audit";
import { clientIp } from "@/lib/http";
import { reportFilename } from "@/lib/lp/figures";
import { findPortalReport } from "@/lib/lp/portal";
import { getCurrentUser } from "@/lib/session";

/** One answer for every report this person may not open, so ids can't be probed. */
const notFound = () => NextResponse.json({ error: "Not found." }, { status: 404, headers: { "Cache-Control": "no-store" } });

/**
 * An LP downloads one of their published statements or letters as PDF, rendered from its
 * frozen text and figures. Only reports linked to the signed-in person's own LP rows are
 * served. Every download is audited in the fund's workspace.
 */
export async function GET(request: Request, context: RouteContext<"/lp/reports/[id]/pdf">) {
  const { id } = await context.params;
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.redirect(new URL(`/sign-in?next=${encodeURIComponent("/lp")}`, request.url), { headers: { "Cache-Control": "no-store" } });
  }
  if (!z.uuid().safeParse(id).success) return notFound();
  const report = await findPortalReport(user.id, id);
  if (!report) return notFound();

  const bytes = await renderReportPdf({
    kind: report.kind,
    title: report.title,
    managerName: report.managerName,
    vehicleName: report.vehicleName,
    period: report.period,
    body: report.body,
    figures: report.figures,
    publishedAt: report.publishedAt,
  });

  const h = await headers();
  await recordAudit({
    workspaceId: report.workspaceId,
    actorType: "user",
    actorId: user.id,
    action: "lp_report.portal_download",
    targetType: "lp_report",
    targetId: report.id,
    meta: { kind: report.kind, period: report.period },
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
