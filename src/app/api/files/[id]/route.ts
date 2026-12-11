import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { files, workspaceMembers } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { clientIp } from "@/lib/http";
import { getCurrentUser } from "@/lib/session";
import { createDownloadUrl } from "@/lib/storage";

/**
 * Opens or downloads a workspace file for a signed-in member. Every access is audited,
 * then answered with a redirect to a 60-second presigned URL.
 * `?download=1` downloads; otherwise the file opens in the browser.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in to open this file." }, { status: 401 });

  const [row] = await getDb()
    .select({ file: files })
    .from(files)
    .innerJoin(
      workspaceMembers,
      and(eq(workspaceMembers.workspaceId, files.workspaceId), eq(workspaceMembers.userId, user.id)),
    )
    .where(and(eq(files.id, id), eq(files.status, "ready")))
    .limit(1);
  if (!row) return NextResponse.json({ error: "File not found." }, { status: 404 });

  const download = new URL(request.url).searchParams.get("download") === "1";
  const h = await headers();
  await recordAudit({
    workspaceId: row.file.workspaceId,
    actorType: "user",
    actorId: user.id,
    action: download ? "file.download" : "file.view",
    targetType: "file",
    targetId: row.file.id,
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
