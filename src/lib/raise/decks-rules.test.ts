import { describe, expect, it } from "vitest";
import { DECK_LABEL_MAX, endOfLocalDay, labelFromFilename, looksLikePdf, versionLabel } from "./decks-rules";

describe("labelFromFilename", () => {
  it("drops the extension and separators", () => {
    expect(labelFromFilename("Acme_Seed-Deck  v3.pdf")).toBe("Acme Seed Deck v3");
  });
  it("falls back when nothing is left", () => {
    expect(labelFromFilename(".pdf")).toBe("Pitch deck");
  });
  it("caps the length", () => {
    expect(labelFromFilename(`${"x".repeat(200)}.pdf`)).toHaveLength(DECK_LABEL_MAX);
  });
});

describe("looksLikePdf", () => {
  it("trusts the declared type", () => {
    expect(looksLikePdf({ name: "deck", type: "application/pdf" })).toBe(true);
    expect(looksLikePdf({ name: "deck.pdf", type: "image/png" })).toBe(false);
  });
  it("uses the extension when the type is blank", () => {
    expect(looksLikePdf({ name: "Deck.PDF", type: "" })).toBe(true);
    expect(looksLikePdf({ name: "deck.key", type: "" })).toBe(false);
  });
});

describe("endOfLocalDay", () => {
  it("is the last millisecond of the local day", () => {
    expect(endOfLocalDay("2026-12-31")).toEqual(new Date(2026, 11, 31, 23, 59, 59, 999));
  });
  it("rejects malformed and impossible dates", () => {
    expect(endOfLocalDay("31/12/2026")).toBeNull();
    expect(endOfLocalDay("2026-02-30")).toBeNull();
  });
});

describe("versionLabel", () => {
  it("prefixes the number", () => {
    expect(versionLabel(4)).toBe("v4");
  });
});
