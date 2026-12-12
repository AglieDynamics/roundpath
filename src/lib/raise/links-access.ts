/**
 * The per-link access cookie a public deck viewer carries after passing the link's gates.
 * Its body records which password it was unlocked with (a fingerprint, so changing or
 * removing the password invalidates it) and the email the viewer typed; an HMAC over the
 * link id and body makes it unforgeable. Signing happens in `links.ts` with the app key;
 * this module only encodes, decodes and evaluates the claims, so it can be unit-tested.
 */
import { z } from "zod";

export const ACCESS_COOKIE_MAX_AGE_SECONDS = 30 * 86_400;

export type AccessClaims = {
  /** Fingerprint of the password hash the viewer unlocked, or null. */
  pw: string | null;
  /** Email the viewer gave at the email gate, or null. */
  email: string | null;
  /** Issued at, in seconds since the epoch. */
  iat: number;
};

const claimsSchema = z.object({
  pw: z.string().max(64).nullable(),
  email: z.email().max(254).nullable(),
  iat: z.number().int().positive(),
});

export function accessCookieName(linkId: string): string {
  return `rp_deck_${linkId}`;
}

/** The exact string the HMAC is computed over; binds the claims to one link. */
export function accessSigningInput(linkId: string, body: string): string {
  return `deck-access:v1:${linkId}:${body}`;
}

export function encodeAccessBody(claims: AccessClaims): string {
  return Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
}

export function serializeAccessCookie(body: string, mac: string): string {
  return `${body}.${mac}`;
}

/** Splits and parses a cookie value. Returns null for anything malformed; the MAC is not checked here. */
export function parseAccessCookie(value: string): { body: string; mac: string; claims: AccessClaims } | null {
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
export function claimsFresh(claims: AccessClaims, nowSeconds: number): boolean {
  return claims.iat <= nowSeconds + 60 && nowSeconds - claims.iat <= ACCESS_COOKIE_MAX_AGE_SECONDS;
}

export type Gate = "password" | "email" | "open";

/**
 * Which gate the viewer faces next, in order: password (if the link has one and the cookie
 * wasn't unlocked with the current password), then email (if required and not given).
 * `claims` must already be MAC-verified and fresh.
 */
export function nextGate(
  link: { passwordFingerprint: string | null; requireEmail: boolean },
  claims: AccessClaims | null,
): Gate {
  if (link.passwordFingerprint && claims?.pw !== link.passwordFingerprint) return "password";
  if (link.requireEmail && !claims?.email) return "email";
  return "open";
}
