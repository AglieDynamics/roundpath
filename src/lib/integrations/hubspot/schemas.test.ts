import { describe, expect, it } from "vitest";
import {
  accountDetailsSchema,
  crmObjectSchema,
  defaultAssociationResponseSchema,
  readErrorBody,
  searchResponseSchema,
  tokenResponseSchema,
  upsertResponseSchema,
} from "./schemas";

/** Response bodies as HubSpot documents them for API version 2026-09. */
describe("HubSpot response schemas", () => {
  it("reads the token response", () => {
    const tokens = tokenResponseSchema.parse({
      token_type: "bearer",
      refresh_token: "na1-aaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
      access_token: "CJSP5qf1KhICAQEYs-gDIIGOBii1",
      hub_id: 1234567,
      scopes: ["oauth", "crm.objects.deals.read"],
      expires_in: 1800,
    });
    expect(tokens.expires_in).toBe(1800);
    expect(tokens.hub_id).toBe(1234567);
    expect(tokenResponseSchema.safeParse({ access_token: "x", expires_in: 1800 }).success).toBe(false);
  });

  it("reads account details", () => {
    const details = accountDetailsSchema.parse({
      portalId: 1234567,
      accountType: "STANDARD",
      timeZone: "Europe/Berlin",
      companyCurrency: "EUR",
      additionalCurrencies: ["USD"],
      utcOffset: "+01:00",
      utcOffsetMilliseconds: 3_600_000,
      uiDomain: "app-eu1.hubspot.com",
      dataHostingLocation: "eu1",
    });
    expect(details.portalName).toBeUndefined();
    expect(details.uiDomain).toBe("app-eu1.hubspot.com");
  });

  it("reads CRM objects with null properties", () => {
    const company = crmObjectSchema.parse({
      id: "512",
      properties: { name: "Acme Robotics", domain: null, hs_object_id: "512" },
      createdAt: "2026-12-14T10:00:00.000Z",
      updatedAt: "2026-12-14T10:00:00.000Z",
      archived: false,
    });
    expect(company.id).toBe("512");
    expect(searchResponseSchema.parse({ total: 0, results: [] }).results).toEqual([]);
  });

  it("reads batch upserts with and without errors", () => {
    const ok = upsertResponseSchema.parse({
      status: "COMPLETE",
      results: [
        {
          id: "901",
          properties: { email: "ada@acme.io", firstname: "Ada" },
          new: true,
          createdAt: "2026-12-14T10:00:00.000Z",
          updatedAt: "2026-12-14T10:00:00.000Z",
          archived: false,
        },
      ],
      startedAt: "2026-12-14T10:00:00.000Z",
      completedAt: "2026-12-14T10:00:00.100Z",
    });
    expect(ok.results[0]?.new).toBe(true);
    const partial = upsertResponseSchema.parse({
      status: "COMPLETE",
      results: [],
      numErrors: 1,
      errors: [{ status: "error", category: "VALIDATION_ERROR", message: "Email address ada@ is invalid", context: {}, links: {} }],
      startedAt: "2026-12-14T10:00:00.000Z",
      completedAt: "2026-12-14T10:00:00.100Z",
    });
    expect(partial.errors?.[0]?.category).toBe("VALIDATION_ERROR");
  });

  it("reads default association results", () => {
    const result = defaultAssociationResponseSchema.parse({
      status: "COMPLETE",
      results: [{ from: { id: "77" }, to: { id: "512" }, associationSpec: { associationCategory: "HUBSPOT_DEFINED", associationTypeId: 341 } }],
      startedAt: "2026-12-14T10:00:00.000Z",
      completedAt: "2026-12-14T10:00:00.100Z",
    });
    expect(result.results[0]?.to.id).toBe("512");
  });

  it("reads error bodies loosely and ignores anything else", () => {
    expect(readErrorBody({ error: "invalid_grant", error_description: "refresh token is invalid, expired or revoked", status: "BAD_REFRESH_TOKEN", message: "refresh token is invalid, expired or revoked" })).toEqual({
      error: "invalid_grant",
      status: "BAD_REFRESH_TOKEN",
      message: "refresh token is invalid, expired or revoked",
    });
    expect(readErrorBody({ status: "error", message: "You have reached your daily limit.", errorType: "RATE_LIMIT", policyName: "DAILY" }).policyName).toBe("DAILY");
    expect(readErrorBody("<html>")).toEqual({});
    expect(readErrorBody(null)).toEqual({});
  });
});
