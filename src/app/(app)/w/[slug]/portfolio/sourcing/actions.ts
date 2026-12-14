"use server";

import { and, eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { deals, listingHides, theses } from "@/db/schema";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { enqueueHubspotDealSync } from "@/lib/integrations/hubspot/jobs";
import { insertDeal } from "@/lib/portfolio/deals";
import { domainFromWebsite } from "@/lib/portfolio/deals-rules";
import { dealNotesFromListing } from "@/lib/portfolio/listing-rules";
import { loadGeography, loadPublishedListing, loadThesis } from "@/lib/portfolio/sourcing";
import { scoreListing } from "@/lib/portfolio/sourcing-score";
import { hasThesisCriteria, thesisInputSchema, type ThesisInput } from "@/lib/portfolio/thesis";
import { authorizeWorkspace } from "@/lib/session";
import { emitDealStageChanged } from "@/lib/webhooks/portfolio-events";

const NOT_INVESTOR = "Only investor workspaces have Sourcing.";
const LISTING_GONE = "This startup took its listing down.";

/** Saves the workspace's thesis. Any plan can set one; it ranks Sourcing. */
export async function saveThesisAction(slug: string, input: ThesisInput): Promise<ActionResult> {
  const parsed = thesisInputSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
  try {
    const ctx = await authorizeWorkspace(slug);
    if (ctx.workspace.kind !== "investor") return fail(NOT_INVESTOR);
    const { countries } = await loadGeography();
    const known = new Set(countries);
    const unknown = parsed.data.countries.filter((c) => !known.has(c));
    if (unknown.length > 0) return fail("Pick countries from the list.", { countries: `Not in the list: ${unknown.join(", ")}` });

    const values = { ...parsed.data, updatedAt: new Date() };
    await getDb()
      .insert(theses)
      .values({ workspaceId: ctx.workspace.id, ...values })
      .onConflictDoUpdate({ target: theses.workspaceId, set: values });
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

const listingId = z.uuid();

/** Hides a listing from this workspace's Sourcing feed. */
export async function hideListingAction(slug: string, listingWorkspaceId: string): Promise<ActionResult> {
  if (!listingId.safeParse(listingWorkspaceId).success) return fail(LISTING_GONE);
  try {
    const ctx = await authorizeWorkspace(slug);
    if (ctx.workspace.kind !== "investor") return fail(NOT_INVESTOR);
    if (!(await loadPublishedListing(listingWorkspaceId))) return fail(LISTING_GONE);
    await getDb()
      .insert(listingHides)
      .values({ investorWorkspaceId: ctx.workspace.id, listingWorkspaceId })
      .onConflictDoNothing();
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

/** Brings a hidden listing back into the feed. */
export async function unhideListingAction(slug: string, listingWorkspaceId: string): Promise<ActionResult> {
  if (!listingId.safeParse(listingWorkspaceId).success) return fail(LISTING_GONE);
  try {
    const ctx = await authorizeWorkspace(slug);
    await getDb()
      .delete(listingHides)
      .where(and(eq(listingHides.investorWorkspaceId, ctx.workspace.id), eq(listingHides.listingWorkspaceId, listingWorkspaceId)));
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

/**
 * Adds a listed startup to the pipeline in Inbound, with the listing's facts, its fit score
 * and notes from the listing. A startup already in the pipeline returns the existing deal.
 */
export async function addListingToPipelineAction(
  slug: string,
  listingWorkspaceId: string,
): Promise<ActionResult<{ dealId: string; created: boolean }>> {
  if (!listingId.safeParse(listingWorkspaceId).success) return fail(LISTING_GONE);
  try {
    const ctx = await authorizeWorkspace(slug, { feature: "portfolio" });
    if (ctx.workspace.kind !== "investor") return fail(NOT_INVESTOR);
    const [listing, thesis, geography] = await Promise.all([
      loadPublishedListing(listingWorkspaceId),
      loadThesis(ctx.workspace.id),
      loadGeography(),
    ]);
    if (!listing) return fail(LISTING_GONE);
    const now = new Date();
    const fitScore = hasThesisCriteria(thesis) ? scoreListing(thesis, listing, geography.countryRegion).score : null;

    const result = await getDb().transaction(async (tx) => {
      // One deal per listing per workspace, even when two people click at once.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`sourcing:${ctx.workspace.id}:${listingWorkspaceId}`}, 0))`);
      const [existing] = await tx
        .select({ id: deals.id })
        .from(deals)
        .where(and(eq(deals.workspaceId, ctx.workspace.id), eq(deals.sourceListingWorkspaceId, listingWorkspaceId)))
        .limit(1);
      if (existing) return { dealId: existing.id, created: false };
      const dealId = await insertDeal(tx, ctx, {
        companyName: listing.name,
        website: listing.website,
        domain: domainFromWebsite(listing.website),
        companyStage: listing.stage,
        sectors: listing.sectors,
        country: listing.country,
        roundSize: listing.roundSize,
        currency: listing.currency,
        source: "sourcing",
        fitScore,
        sourceListingWorkspaceId: listing.workspaceId,
        ownerId: ctx.user.id,
        notes: dealNotesFromListing(listing, now),
      });
      return { dealId, created: true };
    });
    if (result.created) {
      await emitDealStageChanged(ctx.workspace.id, result.dealId, null);
      await enqueueHubspotDealSync(ctx.workspace.id, result.dealId);
    }
    refresh();
    return ok(result);
  } catch (error) {
    return toActionError(error);
  }
}
