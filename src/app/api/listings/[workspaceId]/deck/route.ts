import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { decks, files, listings } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { clientIp } from "@/lib/http";
import { getCurrentUser } from "@/lib/session";
import { createDownloadUrl } from "@/lib/storage";

const answer = (error: string, status: number) =>
  NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Opens the deck a founder attached to their Sourcing listing. Signed-in RoundPath users
 * only, and only while the listing is published. Every view is audited in the founder's
 * workspace, then answered with a redirect to a 60-second presigned URL.
 */
export async function GET(_request: Request, context: RouteContext<"/api/listings/[workspaceId]/deck">) {
  const { workspaceId } = await context.params;
  const user = await getCurrentUser();
  if (!user) return answer("Sign in to open this deck.", 401);
  if (!z.uuid().safeParse(workspaceId).success) return answer("Deck not found.", 404);

  const [row] = await getDb()
    .select({ fileId: files.id, storageKey: files.storageKey, filename: files.filename, contentType: files.contentType })
    .from(listings)
    .innerJoin(decks, and(eq(decks.id, listings.deckId), eq(decks.workspaceId, listings.workspaceId)))
    .innerJoin(files, and(eq(files.id, decks.fileId), eq(files.workspaceId, listings.workspaceId), eq(files.status, "ready")))
    .where(and(eq(listings.workspaceId, workspaceId), eq(listings.published, true)))
    .limit(1);
  if (!row) return answer("This listing has no deck, or it was taken down.", 404);

  const h = await headers();
  await recordAudit({
    workspaceId,
    actorType: "user",
    actorId: user.id,
    action: "listing.deck_view",
    targetType: "file",
    targetId: row.fileId,
    ip: clientIp(h),
    userAgent: h.get("user-agent"),
  });

  const url = await createDownloadUrl(row.storageKey, { filename: row.filename, contentType: row.contentType, inline: true });
  return NextResponse.redirect(url, { status: 302, headers: { "Cache-Control": "no-store" } });
}
