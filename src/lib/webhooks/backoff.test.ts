import { describe, expect, it } from "vitest";
import { RETRY_WINDOW_MS, giveUpAtFor, isSuccessStatus, nextAttemptAt, retryDelayMs } from "./backoff";

describe("webhook backoff", () => {
  it("doubles from one minute up to six hours", () => {
    expect(retryDelayMs(1)).toBe(60_000);
    expect(retryDelayMs(2)).toBe(120_000);
    expect(retryDelayMs(5)).toBe(16 * 60_000);
    expect(retryDelayMs(20)).toBe(6 * 60 * 60_000);
  });

  it("stops at the end of the 24-hour window, trying once more at its edge", () => {
    const created = new Date("2026-12-12T10:00:00Z");
    const giveUp = giveUpAtFor(created);
    expect(giveUp.getTime() - created.getTime()).toBe(RETRY_WINDOW_MS);
    const late = new Date(giveUp.getTime() - 60_000);
    expect(nextAttemptAt(12, late, giveUp)).toEqual(giveUp);
    expect(nextAttemptAt(13, giveUp, giveUp)).toBeNull();
  });

  it("schedules the first retry a minute out", () => {
    const now = new Date("2026-12-12T10:00:00Z");
    expect(nextAttemptAt(1, now, giveUpAtFor(now))?.getTime()).toBe(now.getTime() + 60_000);
  });

  it("counts only 2xx as delivered", () => {
    expect(isSuccessStatus(204)).toBe(true);
    expect(isSuccessStatus(301)).toBe(false);
    expect(isSuccessStatus(500)).toBe(false);
  });
});
