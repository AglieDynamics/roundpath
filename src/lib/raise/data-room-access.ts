/**
 * The two cookies a data room viewer carries, scoped to the room's path:
 * - a code challenge, set when a one-time code is emailed. Its body holds a random nonce and
 *   the expiry; its MAC is computed over the grant id, the grant's email, the code, the nonce
 *   and the expiry, so only the emailed code (for this grant, email and challenge) matches.
 *   The code itself is not in the cookie or the audit log; the only copy on our side is the
 *   queued email's text in the jobs table.
 * - an access cookie, set once the code matches. Its body holds the verified email and the
 *   issue time; its MAC binds it to the grant. It stops counting after 30 days, or as soon as
 *   the grant's email no longer matches.
 * Signing happens in `data-room-public.ts` with the app key; this module only encodes, parses
 * and evaluates, so it can be unit-tested.
 */
import { z } from "zod";
import { ROOM_CODE_LENGTH, ROOM_CODE_TTL_MINUTES } from "@/lib/raise/data-room-rules";

export const CODE_COOKIE = "rp_room_code";
export const ACCESS_COOKIE = "rp_room_access";
export const CODE_TTL_SECONDS = ROOM_CODE_TTL_MINUTES * 60;
export const ACCESS_TTL_SECONDS = 30 * 86_400;
/** Clock skew tolerated between app instances. */
const SKEW_SECONDS = 60;

/** Both cookies are sent only to the room's own pages and routes. */
export function roomCookiePath(slug: string): string {
  return `/room/${slug}`;
}

/** Accepts what people paste ("123 456", "123-456") and keeps the digits. */
export function normalizeCode(input: string): string {
  return input.replace(/[\s-]/g, "");
}

export function isRoomCode(value: string): boolean {
  return value.length === ROOM_CODE_LENGTH && /^\d+$/.test(value);
}

// ---------- signed values ----------

/** `${body}.${mac}`: a base64url JSON body and a hex SHA-256 HMAC. */
export function serializeSigned(body: string, mac: string): string {
  return `${body}.${mac}`;
}

function encodeBody(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

/** Splits a signed value and parses its body with `schema`. Null for anything malformed; the MAC is not checked here. */
function parseSigned<T>(value: string, schema: z.ZodType<T>): { body: string; mac: string; data: T } | null {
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
  const parsed = schema.safeParse(json);
  return parsed.success ? { body, mac, data: parsed.data } : null;
}

// ---------- code challenge ----------

export type CodeChallenge = {
  /** Random per challenge, so attempts can be counted per emailed code. */
  nonce: string;
  /** Expiry, in seconds since the epoch. */
  exp: number;
};

const challengeSchema = z.object({
  nonce: z.string().regex(/^[A-Za-z0-9_-]{16}$/),
  exp: z.number().int().positive(),
});

export function encodeChallenge(challenge: CodeChallenge): string {
  return encodeBody(challenge);
}

export function parseChallengeCookie(value: string): { body: string; mac: string; challenge: CodeChallenge } | null {
  const parsed = parseSigned(value, challengeSchema);
  return parsed ? { body: parsed.body, mac: parsed.mac, challenge: parsed.data } : null;
}

/**
 * The exact string the challenge MAC is computed over. The email is the grant's current
 * address, so changing the grant's email voids codes already sent.
 */
export function codeSigningInput(grantId: string, email: string, code: string, challenge: CodeChallenge): string {
  return `room-code:v1:${grantId}:${email}:${code}:${challenge.nonce}:${challenge.exp}`;
}

/** Not yet expired, and not claiming a lifetime longer than a code ever gets. */
export function challengeLive(challenge: CodeChallenge, nowSeconds: number): boolean {
  return challenge.exp > nowSeconds && challenge.exp <= nowSeconds + CODE_TTL_SECONDS + SKEW_SECONDS;
}

// ---------- access ----------

export type RoomAccessClaims = {
  /** The email the viewer proved they control. */
  email: string;
  /** Issued at, in seconds since the epoch. */
  iat: number;
};

const accessSchema = z.object({
  email: z.email().max(254),
  iat: z.number().int().positive(),
});

export function encodeAccess(claims: RoomAccessClaims): string {
  return encodeBody(claims);
}

export function parseAccessCookie(value: string): { body: string; mac: string; claims: RoomAccessClaims } | null {
  const parsed = parseSigned(value, accessSchema);
  return parsed ? { body: parsed.body, mac: parsed.mac, claims: parsed.data } : null;
}

/** The exact string the access MAC is computed over; binds the claims to one grant. */
export function accessSigningInput(grantId: string, body: string): string {
  return `room-access:v1:${grantId}:${body}`;
}

/**
 * MAC-verified claims still grant access: issued within the last 30 days (and not in the
 * future), for the email the grant is currently shared with.
 */
export function accessValid(claims: RoomAccessClaims, grantEmail: string, nowSeconds: number): boolean {
  const fresh = claims.iat <= nowSeconds + SKEW_SECONDS && nowSeconds - claims.iat <= ACCESS_TTL_SECONDS;
  return fresh && claims.email === grantEmail;
}
