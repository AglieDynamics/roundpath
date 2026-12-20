import { describe, expect, it } from "vitest";
import {
  FAILURE_MESSAGE,
  HubspotError,
  failureForStatus,
  isTransient,
  needsReconnect,
  rateLimitWaitMs,
  tokenFailureForStatus,
} from "./errors";

describe("HubSpot failures", () => {
  it("classifies API statuses", () => {
    expect(failureForStatus(400)).toBe("invalid");
    expect(failureForStatus(401)).toBe("unauthorized");
    expect(failureForStatus(403)).toBe("forbidden");
    expect(failureForStatus(404)).toBe("not_found");
    expect(failureForStatus(409)).toBe("conflict");
    expect(failureForStatus(429)).toBe("rate_limited");
    expect(failureForStatus(502)).toBe("unavailable");
  });

  it("treats a refused token grant as needing a reconnect", () => {
    expect(tokenFailureForStatus(400)).toBe("unauthorized");
    expect(tokenFailureForStatus(401)).toBe("unauthorized");
    expect(tokenFailureForStatus(429)).toBe("rate_limited");
    expect(tokenFailureForStatus(503)).toBe("unavailable");
  });

  it("retries only what a retry can fix and stops on lost access", () => {
    expect(["rate_limited", "unavailable", "network"].every((f) => isTransient(f as never))).toBe(true);
    expect(isTransient("invalid")).toBe(false);
    expect(needsReconnect("unauthorized")).toBe(true);
    expect(needsReconnect("forbidden")).toBe(true);
    expect(needsReconnect("invalid")).toBe(false);
  });

  it("keeps the technical detail apart from the plain message", () => {
    const error = new HubspotError("invalid", "PATCH /crm/objects/2026-09/deals/1 answered 400 VALIDATION_ERROR", { status: 400 });
    expect(error.message).toContain("VALIDATION_ERROR");
    expect(error.plain).toBe(FAILURE_MESSAGE.invalid);
    expect(error.status).toBe(400);
  });
});

describe("rate limit waits", () => {
  const now = Date.parse("2026-12-14T10:00:00Z");

  it("honours Retry-After in seconds or as a date", () => {
    expect(rateLimitWaitMs({ retryAfter: "3", intervalMs: null, policyName: "TEN_SECONDLY_ROLLING", now })).toBe(3000);
    expect(rateLimitWaitMs({ retryAfter: "Mon, 14 Dec 2026 10:00:05 GMT", intervalMs: null, policyName: undefined, now })).toBe(5000);
    expect(rateLimitWaitMs({ retryAfter: "Mon, 14 Dec 2026 09:59:00 GMT", intervalMs: null, policyName: undefined, now })).toBe(0);
  });

  it("falls back to the rate-limit window, then ten seconds", () => {
    expect(rateLimitWaitMs({ retryAfter: null, intervalMs: "10000", policyName: undefined, now })).toBe(10_000);
    expect(rateLimitWaitMs({ retryAfter: "soon", intervalMs: "abc", policyName: undefined, now })).toBe(10_000);
  });

  it("doesn't wait in place for the daily limit", () => {
    expect(rateLimitWaitMs({ retryAfter: "5", intervalMs: null, policyName: "DAILY", now })).toBeNull();
  });
});
