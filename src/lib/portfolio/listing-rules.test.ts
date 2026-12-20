import { describe, expect, it } from "vitest";
import { dealNotesFromListing, listingInputSchema, listingPreview, type ListingInput, type ListingView } from "./listing-rules";

const input = (extra: Partial<ListingInput> = {}): ListingInput => ({
  name: "Acme",
  oneLiner: "Payroll for remote teams",
  stage: "seed",
  country: "Germany",
  roundSize: "2m",
  currency: "EUR",
  sectors: ["Fintech"],
  traction: "",
  teamSize: "8",
  contactEmail: "Founders@Acme.com",
  website: "acme.com",
  deckId: "",
  ...extra,
});

describe("listingInputSchema", () => {
  it("parses the listing form", () => {
    expect(listingInputSchema.parse(input())).toMatchObject({
      roundSize: 2_000_000,
      teamSize: 8,
      contactEmail: "founders@acme.com",
      website: "https://acme.com",
      traction: null,
      deckId: null,
    });
  });

  it("needs one to three sectors and a reachable email", () => {
    expect(listingInputSchema.safeParse(input({ sectors: [] })).success).toBe(false);
    expect(listingInputSchema.safeParse(input({ sectors: ["AI", "Fintech", "Consumer", "Edtech"] })).success).toBe(false);
    expect(listingInputSchema.safeParse(input({ contactEmail: "not an email" })).success).toBe(false);
  });

  it("rejects a fractional team size and a malformed deck id", () => {
    expect(listingInputSchema.safeParse(input({ teamSize: "2.5" })).success).toBe(false);
    expect(listingInputSchema.safeParse(input({ deckId: "deck-1" })).success).toBe(false);
  });
});

describe("dealNotesFromListing", () => {
  const listing: ListingView = {
    workspaceId: "ws",
    name: "Acme",
    oneLiner: "Payroll for remote teams",
    stage: "seed",
    country: "Germany",
    roundSize: 2_000_000,
    currency: "EUR",
    sectors: ["Fintech"],
    traction: "€40K MRR, 20% month on month",
    teamSize: 8,
    contactEmail: "founders@acme.com",
    website: null,
    hasDeck: false,
    publishedAt: null,
  };

  it("records what the listing said on the day it was added", () => {
    expect(dealNotesFromListing(listing, new Date(2026, 11, 12))).toBe(
      [
        "Added from Sourcing on 12 Dec 2026.",
        "",
        "Payroll for remote teams",
        "",
        "Traction: €40K MRR, 20% month on month",
        "",
        "Stage: Seed",
        "Round: €2M",
        "Team: 8",
        "Contact: founders@acme.com",
      ].join("\n"),
    );
  });
});

describe("listingPreview", () => {
  it("shows the parsed values as investors would see them", () => {
    expect(listingPreview(input(), { workspaceId: "ws", publishedAt: null })).toMatchObject({
      name: "Acme",
      roundSize: 2_000_000,
      teamSize: 8,
      website: "https://acme.com",
      hasDeck: false,
    });
  });

  it("uses placeholders for blanks and drops values that don't parse yet", () => {
    const preview = listingPreview(input({ name: " ", oneLiner: "", roundSize: "lots", teamSize: "2.5", website: "not a site" }), {
      workspaceId: "ws",
      publishedAt: null,
    });
    expect(preview).toMatchObject({ name: "Your company", oneLiner: "Your one-line pitch", roundSize: null, teamSize: null, website: null });
  });
});
