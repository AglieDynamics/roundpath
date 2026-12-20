import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { clientIp } from "@/lib/http";
import { serveRoomFile } from "@/lib/raise/data-room-public";
import { isLinkSlug } from "@/lib/raise/links-rules";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Downloads a data room file, only when the grant allows downloads. The download is logged
 * with the verified email, then redirected to a 60-second presigned URL. A browser that
 * can't download is sent to the page that explains why: the room (ended, or not verified)
 * or the file (downloads off).
 */
export async function GET(request: Request, { params }: RouteContext<"/room/[slug]/files/[fileId]/download">) {
  const { slug, fileId } = await params;
  if (!isLinkSlug(slug)) return new NextResponse(null, { status: 404, headers: NO_STORE });
  const h = await headers();
  const result = await serveRoomFile(slug, fileId, "download", { ip: clientIp(h), userAgent: h.get("user-agent") });
  const back = (path: string) => NextResponse.redirect(new URL(path, request.url), { status: 303, headers: NO_STORE });
  switch (result.status) {
    case "ok":
      return NextResponse.redirect(result.url, { status: 302, headers: { ...NO_STORE, "Referrer-Policy": "no-referrer" } });
    case "not_allowed":
      return back(`/room/${slug}/files/${encodeURIComponent(fileId)}`);
    case "too_many":
      return new NextResponse(null, { status: 429, headers: { ...NO_STORE, "Retry-After": "3600" } });
    case "unreadable":
    case "missing":
      return back(`/room/${slug}`);
  }
}
