/**
 * How RoundPath reads HubSpot failures: which ones a retry can fix, which ones need the owner
 * to reconnect, and what to tell them. Pure, so the rules are unit-tested.
 */

export type HubspotFailure =
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "invalid"
  | "rate_limited"
  | "unavailable"
  | "network"
  | "unexpected_response";

/** What the owner sees in settings, in plain words. */
export const FAILURE_MESSAGE: Record<HubspotFailure, string> = {
  unauthorized: "HubSpot no longer accepts RoundPath’s access, so syncing has stopped. Reconnect HubSpot to continue.",
  forbidden:
    "HubSpot turned RoundPath down because a permission is missing, so syncing has stopped. Reconnect HubSpot and approve every permission it asks for.",
  not_found: "HubSpot couldn’t find a record RoundPath expected. The next change to the deal sends it again.",
  conflict: "HubSpot already has a record with the same details. Check for duplicates in HubSpot.",
  invalid: "HubSpot didn’t accept the deal’s details. Check that the pipeline and stages you mapped still exist in HubSpot.",
  rate_limited: "HubSpot asked RoundPath to slow down. The sync tries again shortly.",
  unavailable: "HubSpot wasn’t available. The sync tries again shortly.",
  network: "RoundPath couldn’t reach HubSpot. The sync tries again shortly.",
  unexpected_response: "HubSpot sent a reply RoundPath didn’t understand. Changes to the deal try again.",
};

/**
 * A failed HubSpot call. `message` is for logs and the job table (method, path, status and
 * HubSpot's category, never tokens or request bodies); `plain` is for the person.
 */
export class HubspotError extends Error {
  readonly failure: HubspotFailure;
  readonly status: number | null;

  constructor(failure: HubspotFailure, detail: string, options: { status?: number; cause?: unknown } = {}) {
    super(`HubSpot ${failure}: ${detail}`, { cause: options.cause });
    this.name = "HubspotError";
    this.failure = failure;
    this.status = options.status ?? null;
  }

  get plain(): string {
    return FAILURE_MESSAGE[this.failure];
  }
}

export function failureForStatus(status: number): HubspotFailure {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "unavailable";
  return "invalid";
}

/** The token endpoint answers 400 for a revoked, expired or unknown grant: only a reconnect helps. */
export function tokenFailureForStatus(status: number): HubspotFailure {
  if (status === 429) return "rate_limited";
  if (status >= 500) return "unavailable";
  return "unauthorized";
}

/** Failures the job queue's retry can fix. */
export function isTransient(failure: HubspotFailure): boolean {
  return failure === "rate_limited" || failure === "unavailable" || failure === "network";
}

/** Failures that stop the connection until the owner reconnects. */
export function needsReconnect(failure: HubspotFailure): boolean {
  return failure === "unauthorized" || failure === "forbidden";
}

/** Longest pause inside one job before leaving the wait to the job queue's retry. */
export const MAX_INLINE_WAIT_MS = 10_000;
const DEFAULT_WAIT_MS = 10_000;

/**
 * How long to wait after a 429 before the same call may succeed, or null when it won't within
 * a short wait (the daily limit). Uses Retry-After (seconds or an HTTP date) when HubSpot
 * sends it, then the rate-limit window length, then HubSpot's ten-second window.
 */
export function rateLimitWaitMs(input: {
  retryAfter: string | null;
  intervalMs: string | null;
  policyName: string | undefined;
  now: number;
}): number | null {
  if (input.policyName === "DAILY") return null;
  const retryAfter = input.retryAfter?.trim();
  if (retryAfter) {
    if (/^\d+$/.test(retryAfter)) return Number(retryAfter) * 1000;
    const at = Date.parse(retryAfter);
    if (Number.isFinite(at)) return Math.max(0, at - input.now);
  }
  const interval = Number(input.intervalMs);
  if (input.intervalMs && Number.isInteger(interval) && interval > 0) return interval;
  return DEFAULT_WAIT_MS;
}
