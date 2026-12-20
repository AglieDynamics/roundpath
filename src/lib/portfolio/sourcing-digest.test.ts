import { describe, expect, it } from "vitest";
import { isoWeekKey, selectDigestListings, sourcingDigestEmail, type DigestListing } from "./sourcing-digest";
import type { FitThesis } from "./sourcing-score";

describe("isoWeekKey", () => {
  it("returns the ISO week, with the year of the week's Thursday", () => {
    expect(isoWeekKey(new Date("2026-12-12T12:00:00Z"))).toBe("2026-W50");
    expect(isoWeekKey(new Date("2027-01-01T12:00:00Z"))).toBe("2026-W53");
    expect(isoWeekKey(new Date("2026-01-01T12:00:00Z"))).toBe("2026-W01");
    expect(isoWeekKey(new Date("2024-12-30T12:00:00Z"))).toBe("2025-W01");
  });
});

const thesis: FitThesis = { stages: ["seed"], sectors: ["AI"], countries: [], currency: "EUR", roundMin: null, roundMax: null };
const now = new Date("2026-12-12T08:00:00Z");
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);

const listing = (name: string, extra: Partial<DigestListing> = {}): DigestListing => ({
  workspaceId: `ws-${name}`,
  name,
  oneLiner: `${name} does things`,
  stage: "seed",
  sectors: ["AI"],
  country: "Germany",
  roundSize: 1_000_000,
  currency: "EUR",
  publishedAt: daysAgo(1),
  ...extra,
});

describe("selectDigestListings", () => {
  it("keeps listings from the last seven days scoring 70 or more", () => {
    const picked = selectDigestListings(
      [
        listing("Fresh"),
        listing("Stale", { publishedAt: daysAgo(8) }),
        listing("Weak", { stage: "growth", sectors: ["Consumer"] }),
        listing("Unpublished", { publishedAt: null }),
        listing("Hidden"),
      ],
      thesis,
      {},
      { now, excludedWorkspaceIds: new Set(["ws-Hidden"]) },
    );
    expect(picked.map((p) => p.listing.name)).toEqual(["Fresh"]);
    expect(picked[0]?.fit.score).toBe(100);
  });
});

describe("sourcingDigestEmail", () => {
  it("lists each match with its fit and links to Sourcing", () => {
    const matches = selectDigestListings([listing("Acme")], thesis, {}, { now, excludedWorkspaceIds: new Set() });
    const email = sourcingDigestEmail({ workspaceName: "North Fund", matches, sourcingUrl: "https://app.test/w/north/portfolio/sourcing" });
    expect(email.subject).toBe("1 new startup matches your thesis");
    expect(email.text).toContain("- Acme (Seed, Germany), fit 100/100: Acme does things");
    expect(email.text).toContain("See them in Sourcing: https://app.test/w/north/portfolio/sourcing");
  });
});
