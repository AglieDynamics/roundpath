import { and, arrayContains, eq, exists, or, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { evaluationOrders, files, orderFiles, orderMessages, reviewGates } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { clientIp } from "@/lib/http";
import { currentStaff, visibleOrders } from "@/lib/review/access";
import { createDownloadUrl } from "@/lib/storage";

const notFound = () => NextResponse.json({ error: "Not found." }, { status: 404, headers: { "Cache-Control": "no-store" } });

/**
 * Opens a file for a reviewer: the founder's material, gate evidence or a file on the order
 * thread, of an order the reviewer can open in the console. Every access is audited as a
 * staff action, then answered with a redirect to a 60-second presigned URL. Anyone else
 * gets a plain not-found. `?download=1` downloads; otherwise the file opens in the browser.
 */
export async function GET(request: Request, ctx: RouteContext<"/review/files/[fileId]">) {
  const { fileId } = await ctx.params;
  const staff = await currentStaff();
  if (!staff || !z.uuid().safeParse(fileId).success) return notFound();

  const db = getDb();
  const [row] = await db
    .select({ file: files, orderId: evaluationOrders.id })
    .from(files)
    .innerJoin(evaluationOrders, eq(evaluationOrders.workspaceId, files.workspaceId))
    .where(
      and(
        eq(files.id, fileId),
        eq(files.status, "ready"),
        visibleOrders(staff),
        or(
          exists(
            db
              .select({ one: sql`1` })
              .from(orderFiles)
              .where(and(eq(orderFiles.orderId, evaluationOrders.id), eq(orderFiles.fileId, files.id))),
          ),
          exists(
            db
              .select({ one: sql`1` })
              .from(reviewGates)
              .where(and(eq(reviewGates.orderId, evaluationOrders.id), arrayContains(reviewGates.evidenceFileIds, [fileId]))),
          ),
          exists(
            db
              .select({ one: sql`1` })
              .from(orderMessages)
              .where(and(eq(orderMessages.orderId, evaluationOrders.id), arrayContains(orderMessages.fileIds, [fileId]))),
          ),
        ),
      ),
    )
    .limit(1);
  if (!row) return notFound();

  const download = new URL(request.url).searchParams.get("download") === "1";
  const h = await headers();
  await recordAudit({
    workspaceId: row.file.workspaceId,
    actorType: "staff",
    actorId: staff.user.id,
    action: download ? "file.download" : "file.view",
    targetType: "file",
    targetId: row.file.id,
    meta: { orderId: row.orderId, via: "review_console" },
    ip: clientIp(h),
    userAgent: h.get("user-agent"),
  });

  const url = await createDownloadUrl(row.file.storageKey, {
    filename: row.file.filename,
    contentType: row.file.contentType,
    inline: !download,
  });
  return NextResponse.redirect(url, { status: 302, headers: { "Cache-Control": "no-store" } });
}
