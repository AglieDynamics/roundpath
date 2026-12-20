import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { renderMemoPdf } from "@/components/evaluate/MemoPdf";
import { recordAudit } from "@/lib/audit";
import { evaluationViewFor, getOrder } from "@/lib/evaluate/orders";
import { loadReleasedReview } from "@/lib/evaluate/premium-orders";
import { isoDate } from "@/lib/format";
import { clientIp } from "@/lib/http";
import { slugify } from "@/lib/slug";
import { AuthorizationError, authorizeWorkspace, type WorkspaceContext } from "@/lib/session";

const deny = (error: string, status: number) => NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Downloads the IC memo of a released Pro or Premium evaluation as PDF (Premium with its
 * signed review). Any member can, viewers and read-only workspaces included. Every download
 * is audited.
 */
export async function GET(_request: Request, context: RouteContext<"/w/[slug]/raise/evaluations/[orderId]/memo">) {
  const { slug, orderId } = await context.params;
  let ctx: WorkspaceContext;
  try {
    ctx = await authorizeWorkspace(slug, { role: "viewer" });
  } catch (error) {
    if (error instanceof AuthorizationError) return deny(error.message, 403);
    throw error;
  }
  if (ctx.workspace.kind !== "founder" || !z.uuid().safeParse(orderId).success) return deny("This evaluation doesn’t exist.", 404);

  const order = await getOrder(ctx.workspace.id, orderId);
  if (!order) return deny("This evaluation doesn’t exist.", 404);
  if (order.state !== "released" && order.state !== "shared") return deny("The memo is ready once the evaluation is released.", 409);
  const premium = order.tier === "premium";
  const [view, review] = await Promise.all([
    evaluationViewFor(order.id, { signed: premium }),
    premium ? loadReleasedReview(order) : null,
  ]);
  if (!view?.detail) return deny("Snapshot evaluations have no IC memo. Order Pro for the full memo.", 404);

  const body = new Uint8Array(await renderMemoPdf(view, review));
  const h = await headers();
  await recordAudit({
    workspaceId: ctx.workspace.id,
    actorType: "user",
    actorId: ctx.user.id,
    action: "evaluation.memo_download",
    targetType: "evaluation",
    targetId: view.evaluationId,
    meta: { orderId: order.id, version: view.version },
    ip: clientIp(h),
    userAgent: h.get("user-agent"),
  });

  return new Response(body, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${slugify(order.companyName)}-ic-memo-${isoDate(new Date())}.pdf"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
