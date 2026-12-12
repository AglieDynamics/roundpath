import "server-only";
import { and, asc, count, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { investors, shortlistItems } from "@/db/schema";
import { toShortlistStatus, type ShortlistExportRow, type ShortlistStatus } from "./shortlist-model";

/** Investor ids on a person's shortlist. */
export async function getShortlistedIds(userId: string): Promise<string[]> {
  const rows = await getDb()
    .select({ investorId: shortlistItems.investorId })
    .from(shortlistItems)
    .where(eq(shortlistItems.userId, userId));
  return rows.map((r) => r.investorId);
}

export type ShortlistEntry = ShortlistExportRow & {
  faviconUrl: string | null;
  savedAt: Date;
};

/** A person's shortlist, oldest first, with the investor fields the table and export show. */
export async function listShortlist(userId: string): Promise<ShortlistEntry[]> {
  const rows = await getDb()
    .select({
      id: investors.id,
      name: investors.name,
      type: investors.type,
      location: investors.location,
      stageCodes: investors.stageCodes,
      sectors: investors.sectors,
      chequeText: investors.chequeText,
      fundSizeText: investors.fundSizeText,
      fundYear: investors.fundYear,
      website: investors.website,
      linkedinUrl: investors.linkedinUrl,
      faviconUrl: investors.faviconUrl,
      status: shortlistItems.status,
      note: shortlistItems.note,
      savedAt: shortlistItems.createdAt,
    })
    .from(shortlistItems)
    .innerJoin(investors, eq(investors.id, shortlistItems.investorId))
    .where(eq(shortlistItems.userId, userId))
    .orderBy(asc(shortlistItems.createdAt), asc(investors.name));
  return rows.map((r) => ({ ...r, status: toShortlistStatus(r.status) }));
}

export type AddResult = { added: boolean; full: boolean };

/**
 * Saves an investor unless the shortlist already holds `limit`. Saving one that is already
 * there succeeds without a change. Counts and inserts in one transaction.
 */
export async function addToShortlist(userId: string, investorId: string, limit: number): Promise<AddResult> {
  return getDb().transaction(async (tx) => {
    const [existing] = await tx
      .select({ investorId: shortlistItems.investorId })
      .from(shortlistItems)
      .where(and(eq(shortlistItems.userId, userId), eq(shortlistItems.investorId, investorId)))
      .limit(1);
    if (existing) return { added: false, full: false };
    const [{ total } = { total: 0 }] = await tx
      .select({ total: count() })
      .from(shortlistItems)
      .where(eq(shortlistItems.userId, userId));
    if (total >= limit) return { added: false, full: true };
    await tx.insert(shortlistItems).values({ userId, investorId }).onConflictDoNothing();
    return { added: true, full: false };
  });
}

export async function removeFromShortlist(userId: string, investorId: string): Promise<void> {
  await getDb()
    .delete(shortlistItems)
    .where(and(eq(shortlistItems.userId, userId), eq(shortlistItems.investorId, investorId)));
}

/** Updates status and/or note; returns false when the investor isn't on the shortlist. */
export async function updateShortlistItem(
  userId: string,
  investorId: string,
  patch: { status?: ShortlistStatus; note?: string | null },
): Promise<boolean> {
  const updated = await getDb()
    .update(shortlistItems)
    .set(patch)
    .where(and(eq(shortlistItems.userId, userId), eq(shortlistItems.investorId, investorId)))
    .returning({ investorId: shortlistItems.investorId });
  return updated.length > 0;
}
