import "server-only";
import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { companies, decks, listings } from "@/db/schema";
import { currentRound } from "@/lib/raise/add-investors";
import { versionLabel } from "@/lib/raise/decks-rules";
import type { CurrentUser } from "@/lib/session";
import { isCurrency, isSector } from "./deals-rules";
import { MAX_LISTING_SECTORS, type ListingInput } from "./listing-rules";

/** The founder's own listing for the editor. Every query is scoped to the founder workspace. */

export type ListingState = {
  published: boolean;
  publishedAt: Date | null;
  updatedAt: Date;
};

export type DeckOption = { id: string; label: string };

export type ListingEditorData = {
  /** What the form starts with: the saved listing, or the company and round when there is none. */
  draft: ListingInput;
  state: ListingState | null;
  decks: DeckOption[];
};

const text = (value: string | number | null | undefined) => (value == null ? "" : String(value));

export async function loadListingEditor(workspaceId: string, user: CurrentUser): Promise<ListingEditorData> {
  const db = getDb();
  const [[listing], [company], round, deckRows] = await Promise.all([
    db.select().from(listings).where(eq(listings.workspaceId, workspaceId)).limit(1),
    db.select().from(companies).where(eq(companies.workspaceId, workspaceId)).limit(1),
    currentRound(workspaceId),
    db
      .select({ id: decks.id, label: decks.label, version: decks.version })
      .from(decks)
      .where(eq(decks.workspaceId, workspaceId))
      .orderBy(desc(decks.version)),
  ]);
  const deckOptions = deckRows.map((d) => ({ id: d.id, label: `${d.label} (${versionLabel(d.version)})` }));

  if (listing) {
    return {
      draft: {
        name: listing.name,
        oneLiner: listing.oneLiner,
        stage: listing.stage,
        country: text(listing.country),
        roundSize: text(listing.roundSize),
        currency: isCurrency(listing.currency) ? listing.currency : "EUR",
        sectors: listing.sectors.filter(isSector),
        traction: text(listing.traction),
        teamSize: text(listing.teamSize),
        contactEmail: listing.contactEmail,
        website: text(listing.website),
        deckId: text(listing.deckId),
      },
      state: { published: listing.published, publishedAt: listing.publishedAt, updatedAt: listing.updatedAt },
      decks: deckOptions,
    };
  }

  return {
    draft: {
      name: company?.name ?? "",
      oneLiner: company?.oneLiner ?? "",
      stage: company?.stage ?? round?.stage ?? "seed",
      country: text(company?.country),
      roundSize: text(round?.targetAmount),
      currency: round && isCurrency(round.currency) ? round.currency : "EUR",
      sectors: (company?.sectors ?? []).filter(isSector).slice(0, MAX_LISTING_SECTORS),
      traction: "",
      teamSize: text(company?.teamSize),
      contactEmail: user.email,
      website: text(company?.website),
      // Sharing a deck is opt-in: the founder picks one.
      deckId: "",
    },
    state: null,
    decks: deckOptions,
  };
}
