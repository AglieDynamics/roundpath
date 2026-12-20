/**
 * The cookie that proves a browser sent a company's updates, so the same submitter can edit
 * them within the edit window. Its body lists the update ids this browser sent; an HMAC over
 * the company id and body makes it unforgeable. Signing happens in `updates.ts` with the app
 * key; this module only encodes, decodes and evaluates the claims, so it can be unit-tested.
 */
import { z } from "zod";
import { EDIT_WINDOW_DAYS } from "./updates-rules";

export const SUBMITTER_COOKIE_MAX_AGE_SECONDS = EDIT_WINDOW_DAYS * 86_400;
/** Enough for two years of monthly updates. */
export const SUBMITTER_COOKIE_MAX_IDS = 24;

export type SubmitterClaims = {
  /** Updates sent from this browser, newest first. */
  ids: string[];
  /** Issued at, in seconds since the epoch. */
  iat: number;
};

const claimsSchema = z.object({
  ids: z.array(z.uuid()).max(SUBMITTER_COOKIE_MAX_IDS),
  iat: z.number().int().positive(),
});

export function submitterCookieName(companyId: string): string {
  return `rp_update_${companyId}`;
}

/** The exact string the HMAC is computed over; binds the claims to one company. */
export function submitterSigningInput(companyId: string, body: string): string {
  return `company-update:v1:${companyId}:${body}`;
}

export function encodeSubmitterBody(claims: SubmitterClaims): string {
  return Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
}

export function serializeSubmitterCookie(body: string, mac: string): string {
  return `${body}.${mac}`;
}

/** Splits and parses a cookie value. Null for anything malformed; the MAC is not checked here. */
export function parseSubmitterCookie(value: string): { body: string; mac: string; claims: SubmitterClaims } | null {
  const dot = value.lastIndexOf(".");
  if (dot <= 0) return null;
  const body = value.slice(0, dot);
  const mac = value.slice(dot + 1);
  if (!/^[A-Za-z0-9_-]+$/.test(body) || !/^[0-9a-f]{64}$/.test(mac)) return null;
  let json: unknown;
  try {
    json = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    // Not JSON: a tampered or truncated cookie, treated the same as no cookie.
    return null;
  }
  const parsed = claimsSchema.safeParse(json);
  return parsed.success ? { body, mac, claims: parsed.data } : null;
}

/** Claims older than the cookie lifetime (or issued in the future) don't count. */
export function submitterClaimsFresh(claims: SubmitterClaims, nowSeconds: number): boolean {
  return claims.iat <= nowSeconds + 60 && nowSeconds - claims.iat <= SUBMITTER_COOKIE_MAX_AGE_SECONDS;
}

/** Adds an update this browser just sent, newest first, keeping the list bounded. */
export function withSubmittedUpdate(claims: SubmitterClaims | null, updateId: string, nowSeconds: number): SubmitterClaims {
  const earlier = (claims?.ids ?? []).filter((id) => id !== updateId);
  return { ids: [updateId, ...earlier].slice(0, SUBMITTER_COOKIE_MAX_IDS), iat: nowSeconds };
}
