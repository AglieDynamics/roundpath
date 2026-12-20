import { describe, expect, it } from "vitest";
import { canUnsign, DEFAULT_DILIGENCE_ITEMS, diligenceProgress, moveItem } from "./diligence-rules";

const signedAt = new Date("2026-12-01T09:00:00Z");

describe("DEFAULT_DILIGENCE_ITEMS", () => {
  it("starts every deal with the spec's checklist", () => {
    expect(DEFAULT_DILIGENCE_ITEMS).toEqual([
      "Deck reviewed",
      "Founder call",
      "Market check",
      "Financial model",
      "Customer references",
      "Cap table and legal",
      "IC memo",
    ]);
  });
});

describe("canUnsign", () => {
  it("lets the signer take their signature back", () => {
    expect(canUnsign({ signedBy: "u1", signedAt }, "u1", "member")).toBe(true);
  });

  it("lets an owner unsign anyone's item, including a former member's", () => {
    expect(canUnsign({ signedBy: "u1", signedAt }, "u2", "owner")).toBe(true);
    expect(canUnsign({ signedBy: null, signedAt }, "u2", "owner")).toBe(true);
  });

  it("stops other members and viewers, and unsigned items", () => {
    expect(canUnsign({ signedBy: "u1", signedAt }, "u2", "member")).toBe(false);
    expect(canUnsign({ signedBy: "u1", signedAt }, "u2", "viewer")).toBe(false);
    expect(canUnsign({ signedBy: null, signedAt: null }, "u1", "owner")).toBe(false);
  });
});

describe("moveItem", () => {
  const items = [{ id: "a" }, { id: "b" }, { id: "c" }];

  it("swaps an item with its neighbour", () => {
    expect(moveItem(items, "b", "up")?.map((i) => i.id)).toEqual(["b", "a", "c"]);
    expect(moveItem(items, "b", "down")?.map((i) => i.id)).toEqual(["a", "c", "b"]);
  });

  it("refuses moves past either end or for unknown items", () => {
    expect(moveItem(items, "a", "up")).toBeNull();
    expect(moveItem(items, "c", "down")).toBeNull();
    expect(moveItem(items, "zz", "up")).toBeNull();
  });
});

describe("diligenceProgress", () => {
  it("counts signed items", () => {
    expect(diligenceProgress([{ signedBy: "u1", signedAt }, { signedBy: null, signedAt: null }])).toEqual({ signed: 1, total: 2 });
  });
});
