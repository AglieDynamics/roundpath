"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { getDb } from "@/db";
import { decks, listings } from "@/db/schema";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { listingInputSchema, type ListingInput } from "@/lib/portfolio/listing-rules";
import { loadGeography } from "@/lib/portfolio/sourcing";
import { authorizeWorkspace } from "@/lib/session";

const NOT_FOUNDER = "Only company workspaces can list on Sourcing.";

/**
 * Saves the founder's listing. `publish` also makes it visible to signed-in RoundPath users;
 * otherwise a published listing stays published and a new one stays a draft.
 */
export async function saveListingAction(slug: string, input: ListingInput, publish: boolean): Promise<ActionResult> {
  const parsed = listingInputSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
  try {
    const ctx = await authorizeWorkspace(slug);
    if (ctx.workspace.kind !== "founder") return fail(NOT_FOUNDER);
    const workspaceId = ctx.workspace.id;
    const db = getDb();

    const { deckId, country } = parsed.data;
    if (deckId) {
      const [deck] = await db
        .select({ id: decks.id })
        .from(decks)
        .where(and(eq(decks.id, deckId), eq(decks.workspaceId, workspaceId)))
        .limit(1);
      if (!deck) return fail("Pick one of your decks.", { deckId: "That deck is no longer in Decks and links." });
    }
    if (country && !(await loadGeography()).countries.includes(country)) {
      return fail("Pick a country from the list.", { country: "Pick a country from the list" });
    }

    const [existing] = await db
      .select({ published: listings.published, publishedAt: listings.publishedAt })
      .from(listings)
      .where(eq(listings.workspaceId, workspaceId))
      .limit(1);
    const now = new Date();
    const nowPublished = publish && !existing?.published;
    const values = {
      ...parsed.data,
      published: publish || (existing?.published ?? false),
      publishedAt: nowPublished ? now : (existing?.publishedAt ?? null),
      updatedAt: now,
    };
    await db.transaction(async (tx) => {
      await tx
        .insert(listings)
        .values({ workspaceId, ...values })
        .onConflictDoUpdate({ target: listings.workspaceId, set: values });
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: nowPublished ? "listing.publish" : "listing.update",
          targetType: "listing",
          targetId: workspaceId,
          meta: { deckShared: deckId !== null },
        },
        tx,
      );
    });
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

/** Takes the listing down: investors no longer see it or its deck. It stays saved as a draft. */
export async function takeDownListingAction(slug: string): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug);
    if (ctx.workspace.kind !== "founder") return fail(NOT_FOUNDER);
    const workspaceId = ctx.workspace.id;
    const updated = await getDb().transaction(async (tx) => {
      const rows = await tx
        .update(listings)
        .set({ published: false })
        .where(and(eq(listings.workspaceId, workspaceId), eq(listings.published, true)))
        .returning({ workspaceId: listings.workspaceId });
      if (rows.length > 0) {
        await recordAudit(
          { workspaceId, actorType: "user", actorId: ctx.user.id, action: "listing.take_down", targetType: "listing", targetId: workspaceId },
          tx,
        );
      }
      return rows.length > 0;
    });
    if (!updated) return fail("Your listing isn’t published.");
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}
