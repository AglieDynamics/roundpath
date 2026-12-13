import { describe, expect, it } from "vitest";
import { limitState, windowStartFor } from "./rate-window";

describe("fixed windows", () => {
  it("aligns windows to the minute", () => {
    expect(windowStartFor(new Date("2026-12-12T10:00:42.500Z"), 60_000).toISOString()).toBe("2026-12-12T10:00:00.000Z");
  });

  it("allows up to the limit and says when to retry", () => {
    const now = new Date("2026-12-12T10:00:42Z");
    expect(limitState(600, 600, now, 60_000)).toMatchObject({ allowed: true, remaining: 0 });
    const over = limitState(601, 600, now, 60_000);
    expect(over.allowed).toBe(false);
    expect(over.retryAfterSeconds).toBe(18);
    expect(over.resetAt.toISOString()).toBe("2026-12-12T10:01:00.000Z");
  });
});
