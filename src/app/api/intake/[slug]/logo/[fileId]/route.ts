import { NextResponse } from "next/server";
import { z } from "zod";
import { findPublicLogo } from "@/lib/intake/logo";
import { readObject } from "@/lib/storage";

/**
 * The logo of a public pitch form, for the hosted and embedded form. Served only while the
 * form takes applications and only for the file that is its current logo; anything else gets
 * the same bare 404, so the route says nothing about other files or forms. The file id is in
 * the path, so the image is cached for a year: a new logo has a new URL.
 */

const NOT_FOUND_HEADERS = { "Cache-Control": "no-store" };
const CACHE_FOR_A_YEAR = "public, max-age=31536000, immutable";

export async function GET(request: Request, { params }: RouteContext<"/api/intake/[slug]/logo/[fileId]">) {
  const { slug, fileId } = await params;
  if (!z.uuid().safeParse(fileId).success) return new NextResponse(null, { status: 404, headers: NOT_FOUND_HEADERS });
  const logo = await findPublicLogo(slug, fileId);
  if (!logo) return new NextResponse(null, { status: 404, headers: NOT_FOUND_HEADERS });

  const etag = `"${logo.fileId}"`;
  const cacheHeaders = { "Cache-Control": CACHE_FOR_A_YEAR, ETag: etag };
  if (request.headers.get("if-none-match") === etag) return new NextResponse(null, { status: 304, headers: cacheHeaders });

  const bytes = await readObject(logo.storageKey);
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      ...cacheHeaders,
      "Content-Type": logo.contentType,
      "Content-Length": String(bytes.length),
      "Content-Disposition": "inline",
    },
  });
}
