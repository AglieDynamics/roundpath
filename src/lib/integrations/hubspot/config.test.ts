import { describe, expect, it } from "vitest";
import { HUBSPOT_SCOPES, authorizeUrl, dealRecordUrl, hubspotPaths, isHubspotUiDomain } from "./config";

describe("HubSpot install URL", () => {
  it("asks for every scope, space-separated as %20, with the state", () => {
    const url = authorizeUrl({ clientId: "client-1", redirectUri: "https://app.roundpath.tech/api/integrations/hubspot/callback", state: "abc+/=" });
    expect(url.startsWith("https://app.hubspot.com/oauth/authorize?")).toBe(true);
    expect(url).toContain("scope=crm.objects.deals.read%20crm.objects.deals.write%20crm.objects.companies.read");
    expect(url).not.toContain("+");
    const params = new URL(url).searchParams;
    expect(params.get("client_id")).toBe("client-1");
    expect(params.get("redirect_uri")).toBe("https://app.roundpath.tech/api/integrations/hubspot/callback");
    expect(params.get("scope")?.split(" ")).toEqual([...HUBSPOT_SCOPES]);
    expect(params.get("state")).toBe("abc+/=");
  });
});

describe("HubSpot paths", () => {
  it("uses the 2026-09 API and encodes ids", () => {
    expect(hubspotPaths.token).toBe("/oauth/2026-09/token");
    expect(hubspotPaths.revokeToken).toBe("/oauth/2026-09/token/revoke");
    expect(hubspotPaths.dealPipelines).toBe("/crm/pipelines/2026-09/deals");
    expect(hubspotPaths.object("deals", "12/3")).toBe("/crm/objects/2026-09/deals/12%2F3");
    expect(hubspotPaths.batchUpsert("contacts")).toBe("/crm/objects/2026-09/contacts/batch/upsert");
    expect(hubspotPaths.defaultAssociation("deals", "1", "companies", "2")).toBe(
      "/crm/objects/2026-09/deals/1/associations/default/companies/2",
    );
  });
});

describe("HubSpot record links", () => {
  it("links to the deal in the account's own UI host", () => {
    expect(dealRecordUrl({ uiDomain: "app-eu1.hubspot.com", portalId: "1234567", dealId: "987" })).toBe(
      "https://app-eu1.hubspot.com/contacts/1234567/record/0-3/987",
    );
  });

  it("falls back to app.hubspot.com for a missing or foreign host", () => {
    expect(dealRecordUrl({ uiDomain: null, portalId: "1", dealId: "2" })).toBe("https://app.hubspot.com/contacts/1/record/0-3/2");
    expect(dealRecordUrl({ uiDomain: "evil.example.com", portalId: "1", dealId: "2" })).toBe("https://app.hubspot.com/contacts/1/record/0-3/2");
    expect(isHubspotUiDomain("app.hubspot.com.evil.io")).toBe(false);
  });
});
