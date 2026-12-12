/**
 * Rules for tracked deck links: link state, beacon clamping and time-per-page accounting.
 * Pure and clock-injected: safe for client, server and tests.
 */

export type LinkState = "active" | "expired" | "revoked";

export function linkState(link: { revokedAt: Date | null; expiresAt: Date | null }, now: Date): LinkState {
  if (link.revokedAt) return "revoked";
  if (link.expiresAt && link.expiresAt.getTime() <= now.getTime()) return "expired";
  return "active";
}

/** Link slugs are `randomToken(16)`: 22 base64url characters. Anything else is not a link. */
const LINK_SLUG = /^[A-Za-z0-9_-]{22}$/;

export function isLinkSlug(value: string): boolean {
  return LINK_SLUG.test(value);
}

/** The viewer reports time at least this often while the page is visible. */
export const BEAT_INTERVAL_MS = 10_000;
/** Most time one beacon may add. */
export const BEAT_MAX_MS = 60_000;
/** Time a beacon may claim beyond the wall clock since the previous one (network jitter). */
export const BEAT_SLACK_MS = 2_000;
/** Page bound when a deck's page count is unknown. */
export const MAX_DECK_PAGES = 500;
/** Reopening a link within this window continues the same viewing session. */
export const VIEW_SESSION_IDLE_MS = 30 * 60_000;

/** Clamps a reported page to 1..pageCount (or MAX_DECK_PAGES when the count is unknown). */
export function clampPage(page: number, pageCount: number | null): number {
  const last = pageCount && pageCount > 0 ? pageCount : MAX_DECK_PAGES;
  if (!Number.isFinite(page)) return 1;
  return Math.min(last, Math.max(1, Math.trunc(page)));
}

/**
 * Clamps a beacon's milliseconds to 0..BEAT_MAX_MS and to the time since the view's cursor
 * plus BEAT_SLACK_MS (network jitter), so a client can't claim more time than has passed.
 * The cursor may sit up to the slack ahead of now (see applyBeat), which uses the slack up.
 */
export function clampBeatMs(ms: number, sinceCursorMs: number): number {
  if (!Number.isFinite(ms)) return 0;
  const available = Math.max(0, sinceCursorMs + BEAT_SLACK_MS);
  return Math.round(Math.min(Math.max(0, ms), BEAT_MAX_MS, available));
}

/** A view's stored timing. `lastSeenAt` doubles as the cursor time has been credited up to. */
export type ViewTiming = { pageMs: Record<string, number>; totalMs: number; lastSeenAt: Date };

/**
 * Adds one beacon to a view's stored timing; totals are always derived server-side. The cursor
 * moves to now, or past it by any slack the beacon used, so the slack can't be claimed again
 * by firing beacons quickly: credited time never runs more than BEAT_SLACK_MS ahead of the clock.
 */
export function applyBeat(
  view: ViewTiming,
  beat: { page: number; ms: number },
  pageCount: number | null,
  now: Date,
): ViewTiming {
  const page = String(clampPage(beat.page, pageCount));
  const cursor = view.lastSeenAt.getTime();
  const ms = clampBeatMs(beat.ms, now.getTime() - cursor);
  return {
    pageMs: { ...view.pageMs, [page]: (view.pageMs[page] ?? 0) + ms },
    totalMs: view.totalMs + ms,
    lastSeenAt: new Date(Math.max(now.getTime(), cursor + ms)),
  };
}

/** Number of pages that were on screen for any time. */
export function pagesViewed(pageMs: Record<string, number>): number {
  return Object.values(pageMs).filter((ms) => ms > 0).length;
}

/** Adds up time per page across several views. */
export function sumPageMs(views: readonly { pageMs: Record<string, number> }[]): Record<string, number> {
  const total: Record<string, number> = {};
  for (const view of views) {
    for (const [page, ms] of Object.entries(view.pageMs)) total[page] = (total[page] ?? 0) + ms;
  }
  return total;
}

export type PageTime = { page: number; ms: number; longest: boolean };

/**
 * One entry per page, 1..pageCount (extended to the highest page seen), with the page that
 * held attention longest flagged. Nothing is flagged until some time is recorded.
 */
export function pageTimeline(pageMs: Record<string, number>, pageCount: number | null): PageTime[] {
  const seen = Object.keys(pageMs)
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);
  const last = Math.max(pageCount ?? 0, ...seen, 0);
  const pages = Array.from({ length: last }, (_, i) => ({ page: i + 1, ms: pageMs[String(i + 1)] ?? 0 }));
  const max = Math.max(0, ...pages.map((p) => p.ms));
  const longestPage = max > 0 ? pages.find((p) => p.ms === max)?.page : undefined;
  return pages.map((p) => ({ ...p, longest: p.page === longestPage }));
}

export type LinkStats = { opens: number; totalMs: number; lastViewedAt: Date | null; downloads: number };

export function linkStats(views: readonly { totalMs: number; lastSeenAt: Date; downloaded: boolean }[]): LinkStats {
  let totalMs = 0;
  let downloads = 0;
  let lastViewedAt: Date | null = null;
  for (const v of views) {
    totalMs += v.totalMs;
    if (v.downloaded) downloads++;
    if (!lastViewedAt || v.lastSeenAt > lastViewedAt) lastViewedAt = v.lastSeenAt;
  }
  return { opens: views.length, totalMs, lastViewedAt, downloads };
}

/** Start of the fixed window `now` falls in, for attempt counting. */
export function windowStart(now: Date, windowMs: number): Date {
  return new Date(Math.floor(now.getTime() / windowMs) * windowMs);
}
