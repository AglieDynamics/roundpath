/**
 * What went wrong talking to Gmail or Outlook, classified so a sync knows whether to retry,
 * reset its cursor or ask the person to reconnect, and the plain words shown on the
 * connection. Messages never include tokens or provider URLs. Pure.
 */
import { z } from "zod";

export type ProviderFailure =
  /** The token was revoked, expired or rejected: the person has to reconnect. */
  | "auth"
  /** The account no longer grants the access RoundPath needs. */
  | "permission"
  /** Too many requests: retry later. */
  | "rate_limited"
  /** The provider is down or unreachable: retry later. */
  | "unavailable"
  | "not_found"
  /** A sync position the provider no longer recognises (Gmail history 404, Graph delta 410). */
  | "gone"
  /** Any other refusal, or an answer that doesn't match the documented shape. */
  | "rejected";

export class ProviderError extends Error {
  constructor(
    readonly failure: ProviderFailure,
    readonly status: number | null,
    message: string,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

/** Google's error body. Usage limits come back as 403 with these reasons, not only as 429. */
const googleErrorSchema = z.object({
  error: z.object({ errors: z.array(z.object({ reason: z.string().optional() })).optional() }),
});
const GOOGLE_RATE_REASONS = new Set(["rateLimitExceeded", "userRateLimitExceeded", "dailyLimitExceeded", "quotaExceeded"]);

function isGoogleRateLimit(body: unknown): boolean {
  const parsed = googleErrorSchema.safeParse(body);
  return parsed.success && (parsed.data.error.errors ?? []).some((e) => e.reason !== undefined && GOOGLE_RATE_REASONS.has(e.reason));
}

/** Classifies an API (Gmail or Graph) error response. */
export function apiFailure(status: number, body: unknown): ProviderFailure {
  if (status === 401) return "auth";
  if (status === 403) return isGoogleRateLimit(body) ? "rate_limited" : "permission";
  if (status === 404) return "not_found";
  if (status === 410) return "gone";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "unavailable";
  return "rejected";
}

/**
 * Classifies a token endpoint error. Any client error there (invalid_grant for a revoked or
 * expired grant, interaction_required after a policy change) means the grant is unusable.
 */
export function tokenFailure(status: number): ProviderFailure {
  if (status === 429) return "rate_limited";
  if (status >= 500) return "unavailable";
  return "auth";
}

/** Failures that end syncing until the person reconnects. */
export function needsReconnect(failure: ProviderFailure): boolean {
  return failure === "auth" || failure === "permission";
}

/** The connection's last error, in words the person can act on. */
export function syncErrorMessage(failure: ProviderFailure, mailbox: string): string {
  switch (failure) {
    case "auth":
      return `${mailbox} access expired or was revoked. Reconnect your mailbox to keep logging emails.`;
    case "permission":
      return `${mailbox} no longer lets RoundPath read email headers. Reconnect and allow access.`;
    case "rate_limited":
      return `${mailbox} asked us to slow down. We’ll try again in a few minutes.`;
    case "unavailable":
      return `We couldn’t reach ${mailbox}. We’ll try again in a few minutes.`;
    case "not_found":
    case "gone":
    case "rejected":
      return `${mailbox} sent an answer we couldn’t use. We’ll try again shortly.`;
  }
}
