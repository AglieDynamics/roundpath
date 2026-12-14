import { describe, expect, it } from "vitest";
import { expiresAtFrom, grantedScopes, missingScopes, needsRefresh, REFRESH_MARGIN_MS, tokenResponseSchema } from "./tokens";

describe("tokenResponseSchema", () => {
  it("accepts Google's and Microsoft's documented responses", () => {
    const google = tokenResponseSchema.parse({
      access_token: "ya29.a0-example",
      expires_in: 3599,
      refresh_token: "1//0g-example",
      scope: "https://www.googleapis.com/auth/gmail.metadata",
      token_type: "Bearer",
    });
    expect(google.expires_in).toBe(3599);
    const microsoft = tokenResponseSchema.parse({
      token_type: "Bearer",
      scope: "Mail.ReadBasic User.Read profile openid email",
      expires_in: "4235",
      ext_expires_in: 4235,
      access_token: "eyJ0-example",
      refresh_token: "M.R3_BAY-example",
    });
    expect(microsoft.expires_in).toBe(4235);
    expect(microsoft).not.toHaveProperty("ext_expires_in");
  });

  it("refuses a response without an access token", () => {
    expect(tokenResponseSchema.safeParse({ token_type: "Bearer", expires_in: 3600 }).success).toBe(false);
  });
});

describe("scopes", () => {
  it("compares granted scopes by name, whatever form the provider uses", () => {
    expect(missingScopes(grantedScopes("https://www.googleapis.com/auth/gmail.metadata"), ["https://www.googleapis.com/auth/gmail.metadata"])).toEqual([]);
    expect(missingScopes(grantedScopes("https://graph.microsoft.com/Mail.ReadBasic https://graph.microsoft.com/User.Read"), ["Mail.ReadBasic", "User.Read"])).toEqual([]);
    expect(missingScopes(grantedScopes("User.Read openid"), ["Mail.ReadBasic", "User.Read"])).toEqual(["Mail.ReadBasic"]);
    expect(missingScopes(grantedScopes(undefined), ["https://www.googleapis.com/auth/gmail.metadata"])).toHaveLength(1);
  });
});

describe("refresh timing", () => {
  const now = new Date("2026-12-14T10:00:00Z");

  it("computes expiry from expires_in", () => {
    expect(expiresAtFrom(3600, now)).toEqual(new Date("2026-12-14T11:00:00Z"));
  });

  it("refreshes inside the margin and when the expiry is unknown", () => {
    expect(needsRefresh(new Date(now.getTime() + REFRESH_MARGIN_MS + 1000), now)).toBe(false);
    expect(needsRefresh(new Date(now.getTime() + REFRESH_MARGIN_MS), now)).toBe(true);
    expect(needsRefresh(new Date(now.getTime() - 1000), now)).toBe(true);
    expect(needsRefresh(null, now)).toBe(true);
  });
});
