import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit";
import { canView } from "@/lib/entitlements";
import { isoDate } from "@/lib/format";
import { clientIp } from "@/lib/http";
import { dealsCsv } from "@/lib/portfolio/deals";
import { AuthorizationError, authorizeWorkspace, type WorkspaceContext } from "@/lib/session";

const deny = (error: string, status: number) =>
  NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Downloads the deal pipeline as CSV. Any member can export, including viewers, and exports
 * keep working while the workspace is read-only after a downgrade. Every export is audited.
 */
export async function GET(_request: Request, context: RouteContext<"/w/[slug]/portfolio/deals/export">) {
  const { slug } = await context.params;
  let ctx: WorkspaceContext;
  try {
    ctx = await authorizeWorkspace(slug, { role: "viewer" });
  } catch (error) {
    if (error instanceof AuthorizationError) return deny(error.message, 403);
    throw error;
  }
  if (ctx.workspace.kind !== "investor") return deny("This workspace has no deal pipeline.", 404);
  if (!canView(ctx.access, "portfolio")) return deny("Exports are part of Portfolio. Choose a plan in Billing.", 403);

  // The byte order mark lets spreadsheet apps detect UTF-8.
  const body = `﻿${await dealsCsv(ctx.workspace.id)}`;
  const h = await headers();
  await recordAudit({
    workspaceId: ctx.workspace.id,
    actorType: "user",
    actorId: ctx.user.id,
    action: "deal.export",
    meta: { format: "csv" },
    ip: clientIp(h),
    userAgent: h.get("user-agent"),
  });

  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${ctx.workspace.slug}-deals-${isoDate(new Date())}.csv"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
