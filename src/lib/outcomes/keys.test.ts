import { createHmac, hkdfSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { OUTCOME_KEY_INFO, deriveOutcomeKey, outcomeHmac } from "./keys";

const appKey = Buffer.alloc(32, 7).toString("base64");

describe("deriveOutcomeKey", () => {
  it("derives the key with HKDF-SHA256 from APP_ENCRYPTION_KEY, under its own info label", () => {
    const expected = Buffer.from(hkdfSync("sha256", Buffer.alloc(32, 7), Buffer.alloc(0), "roundpath:outcomes:v1", 32));
    expect(OUTCOME_KEY_INFO).toBe("roundpath:outcomes:v1");
    expect(deriveOutcomeKey(appKey).secret.equals(expected)).toBe(true);
  });

  it("never uses the app key itself", () => {
    expect(deriveOutcomeKey(appKey).secret.equals(Buffer.alloc(32, 7))).toBe(false);
  });

  it("is stable for one app key and differs for another", () => {
    expect(deriveOutcomeKey(appKey).id).toBe(deriveOutcomeKey(appKey).id);
    expect(deriveOutcomeKey(appKey).id).toMatch(/^[0-9a-f]{12}$/);
    expect(deriveOutcomeKey(Buffer.alloc(32, 8).toString("base64")).id).not.toBe(deriveOutcomeKey(appKey).id);
  });

  it("rejects an app key that is not 32 bytes", () => {
    expect(() => deriveOutcomeKey(Buffer.alloc(16, 7).toString("base64"))).toThrow(/32 bytes/);
  });
});

describe("outcomeHmac", () => {
  it("is HMAC-SHA256 under the derived key", () => {
    const key = deriveOutcomeKey(appKey);
    expect(outcomeHmac(key, "event:x")).toBe(createHmac("sha256", key.secret).update("event:x").digest("hex"));
  });

  it("cannot be recomputed with another app key", () => {
    const other = deriveOutcomeKey(Buffer.alloc(32, 8).toString("base64"));
    expect(outcomeHmac(other, "event:x")).not.toBe(outcomeHmac(deriveOutcomeKey(appKey), "event:x"));
  });
});
