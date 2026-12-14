/**
 * The secret behind outcome hashes. Pure (Node's crypto only), so the derivation is
 * unit-tested; the server derives it from APP_ENCRYPTION_KEY in server-key.ts.
 *
 * Dedupe hashes and contributor keys are HMAC-SHA256 under a key derived from
 * APP_ENCRYPTION_KEY with HKDF-SHA256 (info OUTCOME_KEY_INFO). Without the app's secret, a copy
 * of the database or a backup cannot be checked against known workspace, person, card or
 * investor ids, so outcome rows cannot be tied back to who recorded them. The key id, an HMAC of
 * a fixed label, prefixes every dedupe hash so the rollup can tell rows made under another key,
 * or the unkeyed hashes of earlier versions, apart and rebuild them.
 */
import { createHmac, hkdfSync } from "node:crypto";

export const OUTCOME_KEY_INFO = "roundpath:outcomes:v1";

/** APP_ENCRYPTION_KEY is 32 random bytes, base64-encoded. */
const APP_KEY_BYTES = 32;
const OUTCOME_KEY_BYTES = 32;
const KEY_ID_LENGTH = 12;

export type OutcomeKey = {
  readonly secret: Buffer;
  /** Short public fingerprint of the key, safe to store. */
  readonly id: string;
};

function hmacHex(secret: Buffer, message: string): string {
  return createHmac("sha256", secret).update(message).digest("hex");
}

export function deriveOutcomeKey(appEncryptionKey: string): OutcomeKey {
  const ikm = Buffer.from(appEncryptionKey, "base64");
  if (ikm.length !== APP_KEY_BYTES) throw new Error("APP_ENCRYPTION_KEY must be 32 bytes, base64-encoded");
  const secret = Buffer.from(hkdfSync("sha256", ikm, Buffer.alloc(0), OUTCOME_KEY_INFO, OUTCOME_KEY_BYTES));
  return { secret, id: hmacHex(secret, "key-id").slice(0, KEY_ID_LENGTH) };
}

/** HMAC-SHA256 of `message` under the outcome key, as hex. */
export function outcomeHmac(key: OutcomeKey, message: string): string {
  return hmacHex(key.secret, message);
}
