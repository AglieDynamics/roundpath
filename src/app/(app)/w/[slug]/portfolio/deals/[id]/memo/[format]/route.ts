import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { renderIcMemoPdf } from "@/components/portfolio/deals/IcMemoPdf";
import { recordAudit } from "@/lib/audit";
import { canView } from "@/lib/entitlements";
import { isoDate } from "@/lib/format";
import { clientIp } from "@/lib/http";
import { loadDeal, loadDiligence, loadMemo } from "@/lib/portfolio/deals";
import { buildMemoDocument, isMemoFormat, memoFilename } from "@/lib/portfolio/ic-memo";
import { renderMemoDocx } from "@/lib/portfolio/ic-memo-docx";
import { AuthorizationError, authorizeWorkspace, type WorkspaceContext } from "@/lib/session";

const deny = (error: string, status: number) =>
  NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

const CONTENT_TYPE = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
} as const;

/**
 * Exports a deal's saved IC memo as PDF or Word, with the diligence sign-off as it stands.
 * Any member can export, also while the workspace is read-only. Every export is audited.
 */
export async function GET(_request: Request, context: RouteContext<"/w/[slug]/portfolio/deals/[id]/memo/[format]">) {
  const { slug, id, format } = await context.params;
  if (!isMemoFormat(format) || !z.uuid().safeParse(id).success) return deny("This export doesn’t exist.", 404);

  let ctx: WorkspaceContext;
  try {
    ctx = await authorizeWorkspace(slug, { role: "viewer" });
  } catch (error) {
    if (error instanceof AuthorizationError) return deny(error.message, 403);
    throw error;
  }
  if (ctx.workspace.kind !== "investor") return deny("This workspace has no deal pipeline.", 404);
  if (!canView(ctx.access, "portfolio")) return deny("IC memos are part of Portfolio. Choose a plan in Billing.", 403);

  const workspaceId = ctx.workspace.id;
  const deal = await loadDeal(workspaceId, id);
  if (!deal) return deny("This deal is no longer in your pipeline.", 404);
  const [memo, diligence] = await Promise.all([loadMemo(workspaceId, id), loadDiligence(workspaceId, id)]);
  if (!memo) return deny("Save the memo before exporting it.", 404);

  const now = new Date();
  const document = buildMemoDocument({
    body: memo.body,
    companyName: deal.companyName,
    stage: deal.stage,
    workspaceName: ctx.workspace.name,
    diligence,
    exportedAt: now,
  });
  const bytes = format === "pdf" ? await renderIcMemoPdf(document) : await renderMemoDocx(document);

  const h = await headers();
  await recordAudit({
    workspaceId,
    actorType: "user",
    actorId: ctx.user.id,
    action: "ic_memo.export",
    targetType: "deal",
    targetId: deal.id,
    meta: { format },
    ip: clientIp(h),
    userAgent: h.get("user-agent"),
  });

  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": CONTENT_TYPE[format],
      "Content-Disposition": `attachment; filename="${memoFilename(deal.companyName, format, isoDate(now))}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
