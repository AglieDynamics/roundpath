import { describe, expect, it } from "vitest";
import type { StageMapping } from "./mapping";
import {
  NOTES_EXCERPT_MAX,
  closeDateValue,
  companyDomain,
  companyProperties,
  companySearchBody,
  contactUpsertBody,
  dealDescription,
  dealProperties,
  splitName,
  type DealForSync,
} from "./payloads";

const stages: StageMapping = {
  inbound: "s-inbound",
  screening: "s-screening",
  diligence: "s-diligence",
  ic: "s-ic",
  term_sheet: "s-terms",
  closed: "s-won",
  passed: "s-lost",
};
const settings = { pipelineId: "p-1", stages };

const deal: DealForSync = {
  id: "8d5f1f8e-6f0a-4d6b-9c51-1f1c1f1f1f1f",
  companyName: "Acme Robotics",
  website: "https://www.acme.io/about",
  domain: "acme.io",
  stage: "diligence",
  roundSize: 2_500_000,
  currency: "EUR",
  dueDate: "2027-01-31",
  nextStep: "Reference calls with two customers",
  notes: "Strong team.",
  founder: { name: "Ada Lovelace", email: "Ada@Acme.io" },
};

describe("company payloads", () => {
  it("uses the deal's domain, or the website's host without www", () => {
    expect(companyDomain(deal)).toBe("acme.io");
    expect(companyDomain({ domain: null, website: "https://www.Example.com/x" })).toBe("example.com");
    expect(companyDomain({ domain: "  WWW.acme.io ", website: null })).toBe("acme.io");
    expect(companyDomain({ domain: null, website: null })).toBeNull();
  });

  it("sends the name and, when known, the domain", () => {
    expect(companyProperties(deal)).toEqual({ name: "Acme Robotics", domain: "acme.io" });
    expect(companyProperties({ ...deal, domain: null, website: null })).toEqual({ name: "Acme Robotics" });
  });

  it("searches companies by exact domain", () => {
    expect(companySearchBody("acme.io")).toEqual({
      filterGroups: [{ filters: [{ propertyName: "domain", operator: "EQ", value: "acme.io" }] }],
      properties: ["name", "domain"],
      limit: 1,
    });
  });
});

describe("deal payloads", () => {
  it("maps the stage and sends amount, currency, close date and description", () => {
    expect(dealProperties(deal, settings, ["EUR", "USD"])).toEqual({
      dealname: "Acme Robotics",
      pipeline: "p-1",
      dealstage: "s-diligence",
      amount: "2500000",
      deal_currency_code: "EUR",
      closedate: "2027-01-31T12:00:00.000Z",
      description: "Next step: Reference calls with two customers\n\nStrong team.",
    });
  });

  it("puts the round size in the description when HubSpot doesn't use the currency", () => {
    const props = dealProperties({ ...deal, currency: "CHF" }, settings, ["EUR", "USD"]);
    expect(props.amount).toBeUndefined();
    expect(props.deal_currency_code).toBeUndefined();
    expect(props.description).toContain("Round size: CHF");
    expect(props.description).toContain("2,500,000.00");
  });

  it("leaves out empty fields so they never clear HubSpot values", () => {
    const props = dealProperties({ ...deal, roundSize: null, dueDate: null, nextStep: null, notes: "  " }, settings, ["EUR"]);
    expect(props).toEqual({ dealname: "Acme Robotics", pipeline: "p-1", dealstage: "s-diligence" });
  });

  it("maps every RoundPath stage through the saved mapping", () => {
    expect(dealProperties({ ...deal, stage: "passed" }, settings, ["EUR"]).dealstage).toBe("s-lost");
    expect(dealProperties({ ...deal, stage: "term_sheet" }, settings, ["EUR"]).dealstage).toBe("s-terms");
  });

  it("keeps the description short", () => {
    const long = "word ".repeat(400);
    const description = dealDescription({ ...deal, nextStep: null, notes: long }, false);
    expect(description?.length).toBeLessThanOrEqual(NOTES_EXCERPT_MAX);
    expect(description?.endsWith("…")).toBe(true);
    expect(dealDescription({ ...deal, nextStep: null, notes: null }, false)).toBeNull();
  });

  it("sends close dates at noon UTC so the day doesn't shift", () => {
    expect(closeDateValue("2027-03-01")).toBe("2027-03-01T12:00:00.000Z");
  });
});

describe("founder contacts", () => {
  it("splits names into first and last", () => {
    expect(splitName("Ada Lovelace")).toEqual({ firstname: "Ada", lastname: "Lovelace" });
    expect(splitName("  Jan van der Berg ")).toEqual({ firstname: "Jan", lastname: "van der Berg" });
    expect(splitName("Cher")).toEqual({ firstname: "Cher", lastname: null });
  });

  it("upserts by lower-cased email", () => {
    expect(contactUpsertBody({ name: "Ada Lovelace", email: " Ada@Acme.io " })).toEqual({
      inputs: [{ idProperty: "email", id: "ada@acme.io", properties: { email: "ada@acme.io", firstname: "Ada", lastname: "Lovelace" } }],
    });
    expect(contactUpsertBody({ name: "Cher", email: "cher@example.com" }).inputs[0]?.properties).toEqual({
      email: "cher@example.com",
      firstname: "Cher",
    });
  });
});
