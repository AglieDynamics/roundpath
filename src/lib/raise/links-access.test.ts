import { describe, expect, it } from "vitest";
import {
  ACCESS_COOKIE_MAX_AGE_SECONDS,
  accessCookieName,
  accessSigningInput,
  claimsFresh,
  encodeAccessBody,
  nextGate,
  parseAccessCookie,
  serializeAccessCookie,
  type AccessClaims,
} from "./links-access";

const mac = "a".repeat(64);
const claims: AccessClaims = { pw: "0123456789abcdef", email: "partner@fund.vc", iat: 1_800_000_000 };

describe("access cookie encoding", () => {
  it("round-trips claims", () => {
    const value = serializeAccessCookie(encodeAccessBody(claims), mac);
    expect(parseAccessCookie(value)).toEqual({ body: encodeAccessBody(claims), mac, claims });
  });
  it("rejects values without a valid MAC part", () => {
    const body = encodeAccessBody(claims);
    expect(parseAccessCookie(body)).toBeNull();
    expect(parseAccessCookie(`${body}.xyz`)).toBeNull();
    expect(parseAccessCookie(`.${mac}`)).toBeNull();
  });
  it("rejects bodies that aren't claims", () => {
    const notJson = Buffer.from("not json").toString("base64url");
    const wrongShape = Buffer.from(JSON.stringify({ pw: 1 })).toString("base64url");
    const badEmail = encodeAccessBody({ ...claims, email: "nope" });
    expect(parseAccessCookie(`${notJson}.${mac}`)).toBeNull();
    expect(parseAccessCookie(`${wrongShape}.${mac}`)).toBeNull();
    expect(parseAccessCookie(`${badEmail}.${mac}`)).toBeNull();
  });
  it("binds the signature input to the link", () => {
    expect(accessSigningInput("link-a", "body")).not.toBe(accessSigningInput("link-b", "body"));
    expect(accessCookieName("1234")).toBe("rp_deck_1234");
  });
});

describe("claimsFresh", () => {
  it("accepts claims within the cookie lifetime", () => {
    expect(claimsFresh(claims, claims.iat + ACCESS_COOKIE_MAX_AGE_SECONDS)).toBe(true);
  });
  it("rejects expired and future claims", () => {
    expect(claimsFresh(claims, claims.iat + ACCESS_COOKIE_MAX_AGE_SECONDS + 1)).toBe(false);
    expect(claimsFresh(claims, claims.iat - 3_600)).toBe(false);
  });
});

describe("nextGate", () => {
  const open = { passwordFingerprint: null, requireEmail: false };
  const locked = { passwordFingerprint: "0123456789abcdef", requireEmail: true };

  it("opens links without gates", () => {
    expect(nextGate(open, null)).toBe("open");
  });
  it("asks for the password first", () => {
    expect(nextGate(locked, null)).toBe("password");
    expect(nextGate(locked, { ...claims, pw: "other-password-fp" })).toBe("password");
  });
  it("asks for an email once unlocked", () => {
    expect(nextGate(locked, { ...claims, email: null })).toBe("email");
  });
  it("opens when every gate is passed", () => {
    expect(nextGate(locked, claims)).toBe("open");
    expect(nextGate({ passwordFingerprint: null, requireEmail: true }, { pw: null, email: "a@b.co", iat: 1 })).toBe("open");
  });
});
