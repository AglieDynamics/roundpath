import { BEAT_INTERVAL_MS } from "@/lib/raise/links-rules";

const ENDPOINT = "/api/track/deck";

/**
 * Measures how long each page is on screen while the tab is visible and reports it to the
 * tracking endpoint: on page change, every BEAT_INTERVAL_MS, and when the tab is hidden or
 * closed. Time measured before the session opens (or while a beacon can't be queued) is kept
 * per page and sent with the next report. The server clamps and totals everything.
 */
export class ViewTracker {
  private viewId: string | null = null;
  private opening = false;
  /** The server refused the link (revoked, expired, gates lost): stop reporting. */
  private refused = false;
  private stopped = false;
  private page: number;
  /** performance.now() when the current page's visible time last started, or null while hidden. */
  private since: number | null = null;
  private readonly pending = new Map<number, number>();
  private timer: number | undefined;

  constructor(
    private readonly slug: string,
    page: number,
  ) {
    this.page = page;
  }

  start(): void {
    this.since = document.visibilityState === "visible" ? performance.now() : null;
    document.addEventListener("visibilitychange", this.onVisibilityChange);
    window.addEventListener("pagehide", this.onPageHide);
    this.timer = window.setInterval(this.onTick, BEAT_INTERVAL_MS);
    void this.open();
  }

  stop(): void {
    this.flush();
    this.stopped = true;
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    window.removeEventListener("pagehide", this.onPageHide);
    window.clearInterval(this.timer);
  }

  setPage(page: number): void {
    if (page === this.page) return;
    this.flush();
    this.page = page;
  }

  private measure(): void {
    if (this.since === null) return;
    const now = performance.now();
    this.pending.set(this.page, (this.pending.get(this.page) ?? 0) + (now - this.since));
    this.since = now;
  }

  private flush(): void {
    this.measure();
    if (!this.viewId || this.refused || this.stopped) return;
    for (const [page, ms] of this.pending) {
      const rounded = Math.round(ms);
      if (rounded < 1) continue;
      const body = JSON.stringify({ type: "beat", slug: this.slug, viewId: this.viewId, page, ms: rounded });
      // sendBeacon returns false when the browser can't queue it; the time stays pending.
      if (navigator.sendBeacon(ENDPOINT, new Blob([body], { type: "application/json" }))) this.pending.delete(page);
    }
  }

  private async open(): Promise<void> {
    if (this.opening || this.viewId || this.refused || this.stopped) return;
    this.opening = true;
    try {
      const response = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "open", slug: this.slug }),
        credentials: "same-origin",
      });
      if (response.status === 404) {
        this.refused = true;
        return;
      }
      if (!response.ok) return; // Rate limited or a server error: the next tick retries.
      const data: unknown = await response.json();
      if (typeof data === "object" && data !== null && "viewId" in data && typeof data.viewId === "string") {
        this.viewId = data.viewId;
        this.flush();
      }
    } catch {
      // Offline or the request was interrupted: the next tick retries the open.
      return;
    } finally {
      this.opening = false;
    }
  }

  private readonly onTick = () => {
    if (this.viewId) this.flush();
    else void this.open();
  };

  private readonly onVisibilityChange = () => {
    if (document.visibilityState === "hidden") {
      this.flush();
      this.since = null;
    } else {
      this.since = performance.now();
    }
  };

  private readonly onPageHide = () => this.flush();
}
