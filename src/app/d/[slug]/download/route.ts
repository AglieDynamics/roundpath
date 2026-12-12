import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit";
import { clientIp } from "@/lib/http";
import { markDownloaded, readVisitorToken, resolveReadableLink, visitorIdFor } from "@/lib/raise/links";
import { isLinkSlug } from "@/lib/raise/links-rules";
import { createDownloadUrl } from "@/lib/storage";

/**
 * Downloads the PDF behind a tracked link, only when the link allows it. The download is
 * audited and marked on the visitor's latest viewing session. If the link can't be read
 * (revoked, expired, gates not passed, downloads off), the visitor is sent back to the
 * viewer page, which explains why.
 */
export async function GET(request: Request, { params }: RouteContext<"/d/[slug]/download">) {
  const { slug } = await params;
  if (!isLinkSlug(slug)) return new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });

  const readable = await resolveReadableLink(slug);
  if (!readable || !readable.link.allowDownload) {
    return NextResponse.redirect(new URL(`/d/${slug}`, request.url), { status: 303, headers: { "Cache-Control": "no-store" } });
  }

  const { link } = readable;
  const token = await readVisitorToken();
  const viewId = token ? await markDownloaded(link.id, visitorIdFor(link.id, token)) : null;
  const h = await headers();
  await recordAudit({
    workspaceId: link.workspaceId,
    actorType: "public",
    action: "deck_link.download",
    targetType: "deck_link",
    targetId: link.id,
    meta: { fileId: link.file.id, viewId },
    ip: clientIp(h),
    userAgent: h.get("user-agent"),
  });

  const url = await createDownloadUrl(link.file.storageKey, {
    filename: link.file.filename,
    contentType: link.file.contentType,
    inline: false,
  });
  return NextResponse.redirect(url, { status: 302, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
