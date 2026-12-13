/**
 * API key format: `rp_<env>_<id>_<secret>`, e.g. rp_live_Ab3dEf9h_<32 random characters>.
 * The `rp_<env>_<id>` part is the prefix: stored in clear to find the key and to tell keys
 * apart in the UI. Only a SHA-256 hash of the whole key is stored. Pure.
 */

export const KEY_ENVS = ["live", "test"] as const;
export type KeyEnv = (typeof KEY_ENVS)[number];

const KEY_PATTERN = /^rp_(live|test)_([A-Za-z0-9]{8})_([A-Za-z0-9_-]{43})$/;

export type ParsedKey = { env: KeyEnv; prefix: string };

/** Reads a presented key; null for anything that isn't shaped like one of ours. */
export function parseApiKey(value: string): ParsedKey | null {
  const match = KEY_PATTERN.exec(value);
  if (!match) return null;
  const env: KeyEnv = match[1] === "live" ? "live" : "test";
  return { env, prefix: `rp_${env}_${match[2]}` };
}

/** Builds a key from its random parts: an 8-character alphanumeric id and a 43-character secret. */
export function formatApiKey(env: KeyEnv, id: string, secret: string): { key: string; prefix: string } {
  const prefix = `rp_${env}_${id}`;
  return { key: `${prefix}_${secret}`, prefix };
}

/** The bearer token from an Authorization header, or null. */
export function bearerToken(header: string | null): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  return match ? match[1]! : null;
}
