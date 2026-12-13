import { describe, expect, it } from "vitest";
import { newSigningSecret, parseSignatureHeader, signature, signatureHeader, verifySignature } from "./signing";

const secret = "whsec_test-secret";
const body = JSON.stringify({ type: "application.submitted", data: { id: "a1" } });

describe("webhook signatures", () => {
  it("signs timestamp and body together", () => {
    expect(signature(secret, 1_700_000_000, body)).toMatch(/^[0-9a-f]{64}$/);
    expect(signature(secret, 1_700_000_000, body)).not.toBe(signature(secret, 1_700_000_001, body));
  });

  it("verifies a fresh, correct signature", () => {
    const header = signatureHeader(secret, 1_700_000_000, body);
    expect(verifySignature(secret, header, body, 1_700_000_100)).toBe(true);
  });

  it("refuses a changed body, a wrong secret and an old timestamp", () => {
    const header = signatureHeader(secret, 1_700_000_000, body);
    expect(verifySignature(secret, header, `${body} `, 1_700_000_000)).toBe(false);
    expect(verifySignature("whsec_other", header, body, 1_700_000_000)).toBe(false);
    expect(verifySignature(secret, header, body, 1_700_000_000 + 301)).toBe(false);
  });

  it("accepts any of several v1 signatures", () => {
    const good = signature(secret, 1_700_000_000, body);
    const header = `t=1700000000,v1=${"0".repeat(64)},v1=${good}`;
    expect(verifySignature(secret, header, body, 1_700_000_000)).toBe(true);
  });

  it("parses only well-formed headers", () => {
    expect(parseSignatureHeader("t=1,v1=zz")).toBeNull();
    expect(parseSignatureHeader("v1=" + "a".repeat(64))).toBeNull();
    expect(parseSignatureHeader(`t=5,v1=${"a".repeat(64)}`)).toEqual({ timestamp: 5, signatures: ["a".repeat(64)] });
  });

  it("makes prefixed random secrets", () => {
    const a = newSigningSecret();
    expect(a).toMatch(/^whsec_[A-Za-z0-9_-]{43}$/);
    expect(newSigningSecret()).not.toBe(a);
  });
});
