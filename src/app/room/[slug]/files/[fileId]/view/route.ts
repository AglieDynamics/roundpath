import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { clientIp } from "@/lib/http";
import { serveRoomFile } from "@/lib/raise/data-room-public";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * A PDF or image from a data room, for the watermarked viewer. Re-checks the grant and the
 * viewer's verified email, logs the view, then redirects to a 60-second presigned URL. Any
 * other outcome answers a bare 404 (or 429) so the route reveals nothing about the room.
 */
export async function GET(_request: Request, { params }: RouteContext<"/room/[slug]/files/[fileId]/view">) {
  const { slug, fileId } = await params;
  const h = await headers();
  const result = await serveRoomFile(slug, fileId, "view", { ip: clientIp(h), userAgent: h.get("user-agent") });
  switch (result.status) {
    case "ok":
      return NextResponse.redirect(result.url, { status: 302, headers: { ...NO_STORE, "Referrer-Policy": "no-referrer" } });
    case "too_many":
      return new NextResponse(null, { status: 429, headers: { ...NO_STORE, "Retry-After": "3600" } });
    default:
      return new NextResponse(null, { status: 404, headers: NO_STORE });
  }
}
