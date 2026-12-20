/**
 * OAuth 2.0 token endpoint responses (Google and the Microsoft identity platform share the
 * RFC 6749 shape), granted-scope checks and refresh timing. Pure.
 */
import { z } from "zod";

export const tokenResponseSchema = z.object({
  access_token: z.string().min(1),
  /** Seconds. Some Microsoft endpoints send it as a string. */
  expires_in: z.coerce.number().int().positive(),
  refresh_token: z.string().min(1).optional(),
  /** Space-separated scopes actually granted, which can be fewer than asked for. */
  scope: z.string().optional(),
  token_type: z.string().min(1),
});
export type TokenResponse = z.infer<typeof tokenResponseSchema>;

/** Refresh this long before the access token expires, so a sync never starts with a dying token. */
export const REFRESH_MARGIN_MS = 2 * 60_000;

/**
 * A scope's name for comparison: Google grants full URLs and Microsoft may answer
 * "https://graph.microsoft.com/Mail.ReadBasic" for "Mail.ReadBasic", so only the last
 * path segment is compared, ignoring case.
 */
function scopeName(scope: string): string {
  return scope.slice(scope.lastIndexOf("/") + 1).toLowerCase();
}

export function grantedScopes(scope: string | undefined): string[] {
  return (scope ?? "").split(/\s+/).filter(Boolean);
}

/** The scopes from `required` the provider did not grant. */
export function missingScopes(granted: readonly string[], required: readonly string[]): string[] {
  const names = new Set(granted.map(scopeName));
  return required.filter((scope) => !names.has(scopeName(scope)));
}

export function expiresAtFrom(expiresInSeconds: number, now: Date): Date {
  return new Date(now.getTime() + expiresInSeconds * 1000);
}

/** True when the access token is gone or about to be (no expiry known counts as expired). */
export function needsRefresh(expiresAt: Date | null, now: Date): boolean {
  return !expiresAt || expiresAt.getTime() - now.getTime() <= REFRESH_MARGIN_MS;
}
