import { describe, expect, it } from "vitest";
import {
  applicationTags,
  canMoveTo,
  compareForTriage,
  dealNotesFromApplication,
  firstName,
  moreInfoTemplate,
  passReplyTemplate,
  readTriageView,
} from "./triage-rules";

describe("status moves", () => {
  it("follows the triage path and lets passed applications reopen", () => {
    expect(canMoveTo("new", "screening")).toBe(true);
    expect(canMoveTo("new", "invested")).toBe(false);
    expect(canMoveTo("screening", "diligence")).toBe(true);
    expect(canMoveTo("passed", "screening")).toBe(true);
    expect(canMoveTo("invested", "passed")).toBe(false);
  });
});

describe("reply templates", () => {
  const c = { founderName: "Ana Lima", companyName: "Acme", investorName: "Northfield", senderName: "Sam" };

  it("greets the founder by first name and signs off", () => {
    const pass = passReplyTemplate(c);
    expect(pass.startsWith("Hi Ana,")).toBe(true);
    expect(pass).toContain("Acme");
    expect(pass.endsWith("Sam\nNorthfield")).toBe(true);
    expect(moreInfoTemplate(c)).toContain("could you send us");
  });

  it("takes the first word of a name", () => {
    expect(firstName("  Ana Maria Lima ")).toBe("Ana");
  });
});

describe("deal notes", () => {
  it("carries the founder's details and the fit score", () => {
    const notes = dealNotesFromApplication({
      founderName: "Ana",
      founderEmail: "ana@acme.com",
      website: "https://acme.com",
      stage: "seed",
      roundSize: 1_500_000,
      currency: "EUR",
      oneLiner: "Robots that sort parcels.",
      fitScore: 82,
    });
    expect(notes).toContain("Ana <ana@acme.com>");
    expect(notes).toContain("€1.5M");
    expect(notes).toContain("82 out of 100");
  });
});

describe("listing", () => {
  it("ranks by fit, unscored last, newest first among equals", () => {
    const rows = [
      { id: "a", fitScore: null, submittedAt: new Date(3) },
      { id: "b", fitScore: 60, submittedAt: new Date(1) },
      { id: "c", fitScore: 60, submittedAt: new Date(2) },
      { id: "d", fitScore: 90, submittedAt: new Date(0) },
    ];
    expect(rows.sort(compareForTriage).map((r) => r.id)).toEqual(["d", "c", "b", "a"]);
  });

  it("defaults to the review view", () => {
    expect(readTriageView("closed")).toBe("closed");
    expect(readTriageView("nope")).toBe("review");
    expect(readTriageView(undefined)).toBe("review");
  });
});

describe("applicationTags", () => {
  it("tags thesis misses, repeats, failed checks and scoring trouble", () => {
    const tags = applicationTags({
      outOfThesis: true,
      duplicateOfId: "x",
      validation: [
        { check: "domain_resolves", ok: false, message: "" },
        { check: "thesis", ok: false, message: "" },
        { check: "email_domain", ok: true, message: "" },
      ],
      scoringStatus: "failed",
      channel: "api",
    });
    expect(tags.map((t) => t.label)).toEqual(["Out of thesis", "Applied before", "Domain not confirmed", "Scoring failed", "Via API"]);
  });

  it("has nothing to say about a clean application", () => {
    expect(applicationTags({ outOfThesis: false, duplicateOfId: null, validation: [], scoringStatus: "scored", channel: "form" })).toEqual([]);
  });
});
