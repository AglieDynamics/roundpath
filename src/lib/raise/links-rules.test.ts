import { describe, expect, it } from "vitest";
import {
  BEAT_MAX_MS,
  BEAT_SLACK_MS,
  MAX_DECK_PAGES,
  applyBeat,
  clampBeatMs,
  clampPage,
  isLinkSlug,
  linkState,
  linkStats,
  pageTimeline,
  pagesViewed,
  sumPageMs,
  windowStart,
} from "./links-rules";

const now = new Date("2026-12-11T12:00:00Z");

describe("linkState", () => {
  it("is active without revocation or expiry", () => {
    expect(linkState({ revokedAt: null, expiresAt: null }, now)).toBe("active");
  });
  it("is active before the expiry moment", () => {
    expect(linkState({ revokedAt: null, expiresAt: new Date("2026-12-11T12:00:01Z") }, now)).toBe("active");
  });
  it("is expired at and after the expiry moment", () => {
    expect(linkState({ revokedAt: null, expiresAt: now }, now)).toBe("expired");
  });
  it("reports revoked before expired", () => {
    expect(linkState({ revokedAt: new Date("2026-12-01"), expiresAt: new Date("2026-12-02") }, now)).toBe("revoked");
  });
});

describe("isLinkSlug", () => {
  it("accepts 22 base64url characters", () => {
    expect(isLinkSlug("AbCdEfGhIjKlMnOpQrSt_-")).toBe(true);
  });
  it("rejects other lengths and characters", () => {
    expect(isLinkSlug("short")).toBe(false);
    expect(isLinkSlug("AbCdEfGhIjKlMnOpQrSt_-x")).toBe(false);
    expect(isLinkSlug("AbCdEfGhIjKlMnOpQrSt/+")).toBe(false);
  });
});

describe("clampPage", () => {
  it("keeps pages in range", () => {
    expect(clampPage(3, 10)).toBe(3);
  });
  it("clamps below 1 and above the page count", () => {
    expect(clampPage(0, 10)).toBe(1);
    expect(clampPage(-4, 10)).toBe(1);
    expect(clampPage(11, 10)).toBe(10);
  });
  it("truncates fractions and handles non-finite input", () => {
    expect(clampPage(2.9, 10)).toBe(2);
    expect(clampPage(Number.NaN, 10)).toBe(1);
  });
  it("falls back to the page bound when the count is unknown", () => {
    expect(clampPage(10_000, null)).toBe(MAX_DECK_PAGES);
  });
});

describe("clampBeatMs", () => {
  it("clamps to 0..60000", () => {
    expect(clampBeatMs(-5, 120_000)).toBe(0);
    expect(clampBeatMs(90_000, 120_000)).toBe(BEAT_MAX_MS);
  });
  it("never exceeds the time since the cursor plus slack", () => {
    expect(clampBeatMs(30_000, 5_000)).toBe(5_000 + BEAT_SLACK_MS);
    expect(clampBeatMs(30_000, -500)).toBe(BEAT_SLACK_MS - 500);
    expect(clampBeatMs(30_000, -BEAT_SLACK_MS - 1)).toBe(0);
  });
  it("treats non-finite input as zero", () => {
    expect(clampBeatMs(Number.POSITIVE_INFINITY, 10_000)).toBe(0);
  });
});

describe("applyBeat", () => {
  const view = { pageMs: { "1": 4_000 }, totalMs: 4_000, lastSeenAt: new Date(now.getTime() - 20_000) };

  it("accumulates time on the page and the total", () => {
    const next = applyBeat(view, { page: 1, ms: 9_000 }, 12, now);
    expect(next.pageMs).toEqual({ "1": 13_000 });
    expect(next.totalMs).toBe(13_000);
    expect(next.lastSeenAt).toEqual(now);
  });
  it("starts a new page at zero", () => {
    expect(applyBeat(view, { page: 2, ms: 1_500 }, 12, now).pageMs).toEqual({ "1": 4_000, "2": 1_500 });
  });
  it("clamps page and time server-side", () => {
    const next = applyBeat(view, { page: 99, ms: 500_000 }, 12, now);
    expect(next.pageMs["12"]).toBe(20_000 + BEAT_SLACK_MS);
    expect(next.totalMs).toBe(4_000 + 20_000 + BEAT_SLACK_MS);
  });
  it("moves the cursor past now by any slack used, so rapid beacons can't reuse it", () => {
    const first = applyBeat(view, { page: 1, ms: 60_000 }, 12, now);
    expect(first.lastSeenAt).toEqual(new Date(now.getTime() + BEAT_SLACK_MS));
    const second = applyBeat(first, { page: 1, ms: 60_000 }, 12, now);
    const third = applyBeat(second, { page: 2, ms: 60_000 }, 12, new Date(now.getTime() + 500));
    // 20.5 s of wall clock since the stored cursor, plus the one-off slack.
    expect(third.totalMs - view.totalMs).toBe(20_500 + BEAT_SLACK_MS);
  });
  it("keeps the cursor at now when the beacon claims less than the elapsed time", () => {
    expect(applyBeat(view, { page: 1, ms: 1_000 }, 12, now).lastSeenAt).toEqual(now);
  });
  it("does not mutate the stored view", () => {
    applyBeat(view, { page: 1, ms: 1_000 }, 12, now);
    expect(view.pageMs).toEqual({ "1": 4_000 });
  });
});

describe("page aggregation", () => {
  it("sums time per page across views", () => {
    expect(sumPageMs([{ pageMs: { "1": 1_000, "2": 500 } }, { pageMs: { "2": 700, "3": 10 } }])).toEqual({
      "1": 1_000,
      "2": 1_200,
      "3": 10,
    });
  });
  it("counts pages with time", () => {
    expect(pagesViewed({ "1": 1_000, "2": 0, "4": 30 })).toBe(2);
  });
  it("lists every page and flags the longest", () => {
    expect(pageTimeline({ "2": 5_000, "3": 2_000 }, 3)).toEqual([
      { page: 1, ms: 0, longest: false },
      { page: 2, ms: 5_000, longest: true },
      { page: 3, ms: 2_000, longest: false },
    ]);
  });
  it("flags only the first of tied pages and nothing without time", () => {
    expect(pageTimeline({ "1": 10, "2": 10 }, 2).filter((p) => p.longest)).toEqual([{ page: 1, ms: 10, longest: true }]);
    expect(pageTimeline({}, 2).some((p) => p.longest)).toBe(false);
  });
  it("extends past an unknown page count to the highest page seen", () => {
    expect(pageTimeline({ "4": 1 }, null)).toHaveLength(4);
  });
});

describe("linkStats", () => {
  it("summarises views", () => {
    const a = new Date("2026-12-09T10:00:00Z");
    const b = new Date("2026-12-10T10:00:00Z");
    expect(
      linkStats([
        { totalMs: 60_000, lastSeenAt: b, downloaded: true },
        { totalMs: 30_000, lastSeenAt: a, downloaded: false },
      ]),
    ).toEqual({ opens: 2, totalMs: 90_000, lastViewedAt: b, downloads: 1 });
  });
  it("is empty without views", () => {
    expect(linkStats([])).toEqual({ opens: 0, totalMs: 0, lastViewedAt: null, downloads: 0 });
  });
});

describe("windowStart", () => {
  it("floors to the window", () => {
    expect(windowStart(new Date("2026-12-11T12:14:59Z"), 15 * 60_000)).toEqual(new Date("2026-12-11T12:00:00Z"));
  });
});
