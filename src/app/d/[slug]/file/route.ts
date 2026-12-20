import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit";
import { clientIp } from "@/lib/http";
import { resolveReadableLink } from "@/lib/raise/links";
import { createDownloadUrl } from "@/lib/storage";

/**
 * The PDF behind a tracked link, for the public viewer. Re-checks that the link is live and
 * its gates are passed, audits the access, then redirects to a 60-second presigned URL.
 * Any failure answers a bare 404 so the route reveals nothing about the link.
 */
export async function GET(_request: Request, { params }: RouteContext<"/d/[slug]/file">) {
  const { slug } = await params;
  const readable = await resolveReadableLink(slug);
  if (!readable) return new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });

  const { link } = readable;
  const h = await headers();
  await recordAudit({
    workspaceId: link.workspaceId,
    actorType: "public",
    action: "deck_link.file_view",
    targetType: "deck_link",
    targetId: link.id,
    meta: { fileId: link.file.id },
    ip: clientIp(h),
    userAgent: h.get("user-agent"),
  });

  const url = await createDownloadUrl(link.file.storageKey, {
    filename: link.file.filename,
    contentType: link.file.contentType,
    inline: true,
  });
  return NextResponse.redirect(url, { status: 302, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
