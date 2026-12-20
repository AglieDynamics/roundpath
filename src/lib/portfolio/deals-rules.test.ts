import { describe, expect, it } from "vitest";
import { dealFormInput, domainFromWebsite, needsPassReason, newDealSchema, planDealMove } from "./deals-rules";

const now = new Date("2026-12-12T10:00:00Z");

describe("planDealMove", () => {
  it("does nothing when the stage doesn't change", () => {
    expect(planDealMove("ic", "ic", null, now)).toEqual({ kind: "unchanged" });
  });

  it("asks for a reason before a deal moves to Passed", () => {
    expect(planDealMove("screening", "passed", null, now)).toEqual({ kind: "needs_reason" });
    expect(planDealMove("screening", "passed", "Too early", now)).toEqual({
      kind: "move",
      update: { stage: "passed", stageChangedAt: now, passedAt: now, passReason: "Too early" },
    });
  });

  it("clears the pass date but keeps the reason when a deal leaves Passed", () => {
    const plan = planDealMove("passed", "screening", null, now);
    expect(plan).toEqual({ kind: "move", update: { stage: "screening", stageChangedAt: now, passedAt: null } });
  });

  it("only needs a reason when entering Passed", () => {
    expect(needsPassReason("inbound", "passed")).toBe(true);
    expect(needsPassReason("passed", "passed")).toBe(false);
    expect(needsPassReason("ic", "closed")).toBe(false);
  });
});

describe("newDealSchema", () => {
  const form = (fields: Record<string, string>, sectors: string[] = []) => {
    const data = new FormData();
    for (const [key, value] of Object.entries({
      companyName: "Acme",
      website: "",
      companyStage: "",
      country: "",
      roundSize: "",
      currency: "EUR",
      ownerId: "",
      nextStep: "",
      dueDate: "",
      notes: "",
      source: "manual",
      ...fields,
    }))
      data.set(key, value);
    for (const sector of sectors) data.append("sectors", sector);
    return dealFormInput(data);
  };

  it("parses a deal added by hand, with empty optional fields as null", () => {
    const parsed = newDealSchema.parse(form({ website: "acme.com", roundSize: "1.5m", companyStage: "seed" }, ["AI", "Fintech"]));
    expect(parsed).toMatchObject({
      companyName: "Acme",
      website: "https://acme.com",
      companyStage: "seed",
      sectors: ["AI", "Fintech"],
      roundSize: 1_500_000,
      ownerId: null,
      dueDate: null,
      source: "manual",
    });
  });

  it("rejects more than three sectors, system sources and impossible dates", () => {
    expect(newDealSchema.safeParse(form({}, ["AI", "Fintech", "Consumer", "Edtech"])).success).toBe(false);
    expect(newDealSchema.safeParse(form({ source: "sourcing" })).success).toBe(false);
    expect(newDealSchema.safeParse(form({ dueDate: "2026-02-30" })).success).toBe(false);
  });
});

describe("domainFromWebsite", () => {
  it("returns the host without www", () => {
    expect(domainFromWebsite("https://www.Acme.com/about")).toBe("acme.com");
    expect(domainFromWebsite(null)).toBeNull();
    expect(domainFromWebsite("not a url")).toBeNull();
  });
});
