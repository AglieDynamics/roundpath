import { describe, expect, it } from "vitest";
import { apiFailure, needsReconnect, syncErrorMessage, tokenFailure, type ProviderFailure } from "./errors";

describe("apiFailure", () => {
  it("classifies statuses", () => {
    expect(apiFailure(401, null)).toBe("auth");
    expect(apiFailure(404, null)).toBe("not_found");
    expect(apiFailure(410, { error: { code: "SyncStateNotFound" } })).toBe("gone");
    expect(apiFailure(429, null)).toBe("rate_limited");
    expect(apiFailure(503, null)).toBe("unavailable");
    expect(apiFailure(400, null)).toBe("rejected");
  });

  it("tells Gmail's usage limits apart from missing permission on a 403", () => {
    const rateLimited = {
      error: {
        code: 403,
        message: "User Rate Limit Exceeded",
        errors: [{ message: "User Rate Limit Exceeded", domain: "usageLimits", reason: "userRateLimitExceeded" }],
        status: "PERMISSION_DENIED",
      },
    };
    const insufficient = {
      error: {
        code: 403,
        message: "Request had insufficient authentication scopes.",
        errors: [{ message: "Insufficient Permission", domain: "global", reason: "insufficientPermissions" }],
        status: "PERMISSION_DENIED",
      },
    };
    expect(apiFailure(403, rateLimited)).toBe("rate_limited");
    expect(apiFailure(403, insufficient)).toBe("permission");
    expect(apiFailure(403, { error: { code: "ErrorAccessDenied", message: "Access is denied." } })).toBe("permission");
  });
});

describe("tokenFailure", () => {
  it("treats a refused grant as needing a reconnect and server trouble as retryable", () => {
    expect(tokenFailure(400)).toBe("auth");
    expect(tokenFailure(401)).toBe("auth");
    expect(tokenFailure(429)).toBe("rate_limited");
    expect(tokenFailure(500)).toBe("unavailable");
  });
});

describe("syncErrorMessage", () => {
  it("asks for a reconnect only for auth and permission failures", () => {
    const failures: ProviderFailure[] = ["auth", "permission", "rate_limited", "unavailable", "not_found", "gone", "rejected"];
    expect(failures.filter(needsReconnect)).toEqual(["auth", "permission"]);
    expect(syncErrorMessage("auth", "Gmail")).toMatch(/^Gmail access expired or was revoked\. Reconnect/);
    for (const failure of failures) expect(syncErrorMessage(failure, "Outlook")).toMatch(/Outlook/);
  });
});
