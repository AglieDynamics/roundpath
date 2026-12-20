import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { randomToken } from "@/lib/crypto";
import { clientIp } from "@/lib/http";
import {
  consumeAttempt,
  openView,
  readVisitorToken,
  recordBeat,
  resolveReadableLink,
  setVisitorToken,
  visitorIdFor,
} from "@/lib/raise/links";
import { isLinkSlug } from "@/lib/raise/links-rules";

/**
 * View tracking for the public deck viewer.
 * - `open` starts (or continues) the visitor's viewing session and returns its id.
 * - `beat` adds time on one page; sent with navigator.sendBeacon. The server clamps the page
 *   and the milliseconds and keeps every total itself.
 * Both re-check the link and its gates. Unknown or unreadable links get a bare 404.
 */

const MAX_BODY_BYTES = 1024;
const OPENS_PER_HOUR = 60;

const slug = z.string().refine(isLinkSlug);
const trackSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("open"), slug }),
  z.object({
    type: z.literal("beat"),
    slug,
    viewId: z.uuid(),
    page: z.number().int(),
    ms: z.number().finite(),
  }),
]);

const NO_STORE = { "Cache-Control": "no-store" };
const notFound = () => new NextResponse(null, { status: 404, headers: NO_STORE });
const badRequest = () => new NextResponse(null, { status: 400, headers: NO_STORE });

async function readBody(request: Request): Promise<unknown> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) return null;
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return null;
  try {
    return JSON.parse(text);
  } catch {
    // Malformed JSON is answered as a bad request by the caller.
    return null;
  }
}

export async function POST(request: Request) {
  const parsed = trackSchema.safeParse(await readBody(request));
  if (!parsed.success) return badRequest();
  const event = parsed.data;

  const readable = await resolveReadableLink(event.slug);
  if (!readable) return notFound();
  const { link, claims } = readable;

  if (event.type === "beat") {
    const token = await readVisitorToken();
    if (!token) return notFound();
    const recorded = await recordBeat(link, {
      viewId: event.viewId,
      visitorId: visitorIdFor(link.id, token),
      page: event.page,
      ms: event.ms,
    });
    return new NextResponse(null, { status: recorded ? 204 : 404, headers: NO_STORE });
  }

  const h = await headers();
  const ip = clientIp(h);
  if (!(await consumeAttempt(`deck_link.open:${link.id}:${ip ?? "unknown"}`, OPENS_PER_HOUR, 3_600_000))) {
    return new NextResponse(null, { status: 429, headers: { ...NO_STORE, "Retry-After": "3600" } });
  }

  let token = await readVisitorToken();
  if (!token) {
    token = randomToken(16);
    await setVisitorToken(token);
  }
  const { viewId } = await openView(link, {
    visitorId: visitorIdFor(link.id, token),
    viewerEmail: claims?.email ?? null,
    ip,
    userAgent: h.get("user-agent"),
  });
  return NextResponse.json({ viewId }, { headers: NO_STORE });
}
