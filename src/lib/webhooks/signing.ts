/**
 * Webhook signatures. Every delivery carries
 *
 *   RoundPath-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256>
 *
 * where the HMAC is computed with the endpoint's signing secret over `${t}.${raw body}`.
 * Receivers recompute it over the raw request body, compare in constant time and refuse
 * timestamps older than SIGNATURE_TOLERANCE_SECONDS to stop replays. Pure: node:crypto only.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const SIGNATURE_HEADER = "RoundPath-Signature";
export const EVENT_HEADER = "RoundPath-Event";
export const DELIVERY_HEADER = "RoundPath-Delivery";
export const SIGNATURE_TOLERANCE_SECONDS = 300;
export const SECRET_PREFIX = "whsec_";

/** A new signing secret: `whsec_` and 32 random bytes, base64url. */
export function newSigningSecret(): string {
  return `${SECRET_PREFIX}${randomBytes(32).toString("base64url")}`;
}

export function signature(secret: string, timestamp: number, body: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

export function signatureHeader(secret: string, timestamp: number, body: string): string {
  return `t=${timestamp},v1=${signature(secret, timestamp, body)}`;
}

/** Parses `t=…,v1=…`; several v1 values are allowed (e.g. while a secret is rotated). */
export function parseSignatureHeader(header: string): { timestamp: number; signatures: string[] } | null {
  let timestamp: number | null = null;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const [key, value] = part.trim().split("=", 2);
    if (key === "t" && value && /^\d{1,12}$/.test(value)) timestamp = Number(value);
    if (key === "v1" && value && /^[0-9a-f]{64}$/.test(value)) signatures.push(value);
  }
  return timestamp === null || signatures.length === 0 ? null : { timestamp, signatures };
}

/** What a receiver does with a delivery: true only for a fresh, correctly signed body. */
export function verifySignature(secret: string, header: string, body: string, nowSeconds: number): boolean {
  const parsed = parseSignatureHeader(header);
  if (!parsed || Math.abs(nowSeconds - parsed.timestamp) > SIGNATURE_TOLERANCE_SECONDS) return false;
  const expected = Buffer.from(signature(secret, parsed.timestamp, body), "hex");
  return parsed.signatures.some((candidate) => {
    const given = Buffer.from(candidate, "hex");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}
