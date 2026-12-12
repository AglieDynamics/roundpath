import "server-only";
import { and, desc, eq, gt, isNotNull } from "drizzle-orm";
import { getDb } from "@/db";
import { deals, listingHides, listings, theses } from "@/db/schema";
import { getDirectoryData } from "@/lib/directory/investors";
import type { WorkspaceContext } from "@/lib/session";
import type { ListingView } from "./listing-rules";
import { rankListings, type Fit } from "./sourcing-score";
import { hasThesisCriteria, type Thesis } from "./thesis";

/** Data access for Sourcing: the thesis, published listings, hides and what is already in the pipeline. */

export async function loadThesis(workspaceId: string): Promise<Thesis | null> {
  const [row] = await getDb()
    .select({
      stages: theses.stages,
      sectors: theses.sectors,
      countries: theses.countries,
      currency: theses.currency,
      roundMin: theses.roundMin,
      roundMax: theses.roundMax,
      chequeMin: theses.chequeMin,
      chequeMax: theses.chequeMax,
      weeklyDigest: theses.weeklyDigest,
    })
    .from(theses)
    .where(eq(theses.workspaceId, workspaceId))
    .limit(1);
  return row ?? null;
}

export type Geography = {
  /** Directory countries, A to Z: the list founders and investors pick from, so names match. */
  countries: string[];
  /** Regions with their countries, for adding a whole region to a thesis. */
  regions: { name: string; countries: string[] }[];
  countryRegion: Record<string, string>;
};

export async function loadGeography(): Promise<Geography> {
  const data = await getDirectoryData();
  const countries = data.facets.countries.map((c) => c.value).sort((a, b) => a.localeCompare(b));
  const byRegion = new Map<string, string[]>();
  for (const country of countries) {
    const region = data.countryRegion[country];
    if (region) byRegion.set(region, [...(byRegion.get(region) ?? []), country]);
  }
  const regions = [...byRegion].map(([name, list]) => ({ name, countries: list })).sort((a, b) => a.name.localeCompare(b.name));
  return { countries, regions, countryRegion: data.countryRegion };
}

const listingColumns = {
  workspaceId: listings.workspaceId,
  name: listings.name,
  oneLiner: listings.oneLiner,
  stage: listings.stage,
  country: listings.country,
  roundSize: listings.roundSize,
  currency: listings.currency,
  sectors: listings.sectors,
  traction: listings.traction,
  teamSize: listings.teamSize,
  contactEmail: listings.contactEmail,
  website: listings.website,
  deckId: listings.deckId,
  publishedAt: listings.publishedAt,
};

function toView({ deckId, ...row }: Awaited<ReturnType<typeof selectPublished>>[number]): ListingView {
  return { ...row, hasDeck: deckId !== null };
}

function selectPublished(filter: { workspaceId?: string; since?: Date } = {}) {
  return getDb()
    .select(listingColumns)
    .from(listings)
    .where(
      and(
        eq(listings.published, true),
        filter.workspaceId ? eq(listings.workspaceId, filter.workspaceId) : undefined,
        filter.since ? gt(listings.publishedAt, filter.since) : undefined,
      ),
    )
    .orderBy(desc(listings.publishedAt));
}

/** Published listings as investors see them, optionally only those published after `since`. */
export async function loadPublishedListings(since?: Date): Promise<ListingView[]> {
  return (await selectPublished({ since })).map(toView);
}

/** One published listing, or null when it doesn't exist or was taken down. */
export async function loadPublishedListing(listingWorkspaceId: string): Promise<ListingView | null> {
  const [row] = await selectPublished({ workspaceId: listingWorkspaceId });
  return row ? toView(row) : null;
}

export type SourcingEntry = { listing: ListingView; fit: Fit; dealId: string | null };

export type SourcingData = {
  thesis: Thesis | null;
  /** Published listings, hidden or not. */
  listed: number;
  /** Ranked best first, hidden listings left out. Empty until the thesis has criteria. */
  matches: SourcingEntry[];
  hidden: SourcingEntry[];
};

/** Listing workspace ids already in this workspace's pipeline, with the deal for each. */
export async function sourcedDeals(workspaceId: string): Promise<Map<string, string>> {
  const rows = await getDb()
    .select({ listingWorkspaceId: deals.sourceListingWorkspaceId, dealId: deals.id })
    .from(deals)
    .where(and(eq(deals.workspaceId, workspaceId), isNotNull(deals.sourceListingWorkspaceId)));
  return new Map(rows.flatMap((r) => (r.listingWorkspaceId ? [[r.listingWorkspaceId, r.dealId] as const] : [])));
}

export async function hiddenListingIds(workspaceId: string): Promise<Set<string>> {
  const rows = await getDb()
    .select({ id: listingHides.listingWorkspaceId })
    .from(listingHides)
    .where(eq(listingHides.investorWorkspaceId, workspaceId));
  return new Set(rows.map((r) => r.id));
}

/** The workspace's thesis and every published listing ranked against it. */
export async function loadSourcing(ctx: WorkspaceContext): Promise<SourcingData> {
  const workspaceId = ctx.workspace.id;
  const [thesis, published, hidden, inPipeline, geography] = await Promise.all([
    loadThesis(workspaceId),
    loadPublishedListings(),
    hiddenListingIds(workspaceId),
    sourcedDeals(workspaceId),
    getDirectoryData(),
  ]);
  if (!hasThesisCriteria(thesis)) return { thesis, listed: published.length, matches: [], hidden: [] };

  const ranked = rankListings(published, thesis, geography.countryRegion).map(({ listing, fit }) => ({
    listing,
    fit,
    dealId: inPipeline.get(listing.workspaceId) ?? null,
  }));
  return {
    thesis,
    listed: published.length,
    matches: ranked.filter((e) => !hidden.has(e.listing.workspaceId)),
    hidden: ranked.filter((e) => hidden.has(e.listing.workspaceId)),
  };
}
