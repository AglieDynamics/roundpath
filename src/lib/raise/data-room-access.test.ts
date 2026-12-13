import { describe, expect, it } from "vitest";
import {
  ACCESS_TTL_SECONDS,
  CODE_TTL_SECONDS,
  accessSigningInput,
  accessValid,
  challengeLive,
  codeSigningInput,
  encodeAccess,
  encodeChallenge,
  isRoomCode,
  normalizeCode,
  parseAccessCookie,
  parseChallengeCookie,
  roomCookiePath,
  serializeSigned,
  type CodeChallenge,
  type RoomAccessClaims,
} from "./data-room-access";

const mac = "b".repeat(64);
const now = 1_800_000_000;
const challenge: CodeChallenge = { nonce: "AbCdEfGhIjKlMnOp", exp: now + CODE_TTL_SECONDS };
const claims: RoomAccessClaims = { email: "partner@fund.vc", iat: now };

describe("codes", () => {
  it("keeps the digits people paste", () => {
    expect(normalizeCode(" 123 456 ")).toBe("123456");
    expect(normalizeCode("123-456")).toBe("123456");
  });
  it("accepts exactly six digits", () => {
    expect(isRoomCode("012345")).toBe(true);
    expect(isRoomCode("12345")).toBe(false);
    expect(isRoomCode("1234567")).toBe(false);
    expect(isRoomCode("12345a")).toBe(false);
  });
  it("scopes cookies to the room", () => {
    expect(roomCookiePath("abc")).toBe("/room/abc");
  });
});

describe("code challenge", () => {
  it("round-trips", () => {
    const body = encodeChallenge(challenge);
    expect(parseChallengeCookie(serializeSigned(body, mac))).toEqual({ body, mac, challenge });
  });
  it("rejects malformed values", () => {
    const body = encodeChallenge(challenge);
    expect(parseChallengeCookie(body)).toBeNull();
    expect(parseChallengeCookie(`${body}.short`)).toBeNull();
    expect(parseChallengeCookie(`${encodeChallenge({ ...challenge, nonce: "x" })}.${mac}`)).toBeNull();
    expect(parseChallengeCookie(`${Buffer.from("{").toString("base64url")}.${mac}`)).toBeNull();
  });
  it("binds the MAC input to grant, email, code and challenge", () => {
    const base = codeSigningInput("g1", "a@b.co", "123456", challenge);
    expect(codeSigningInput("g2", "a@b.co", "123456", challenge)).not.toBe(base);
    expect(codeSigningInput("g1", "c@b.co", "123456", challenge)).not.toBe(base);
    expect(codeSigningInput("g1", "a@b.co", "123457", challenge)).not.toBe(base);
    expect(codeSigningInput("g1", "a@b.co", "123456", { ...challenge, exp: challenge.exp + 1 })).not.toBe(base);
    expect(codeSigningInput("g1", "a@b.co", "123456", { ...challenge, nonce: "ZZZZZZZZZZZZZZZZ" })).not.toBe(base);
  });
  it("lives for ten minutes and no longer", () => {
    expect(challengeLive(challenge, now)).toBe(true);
    expect(challengeLive(challenge, challenge.exp - 1)).toBe(true);
    expect(challengeLive(challenge, challenge.exp)).toBe(false);
    expect(challengeLive({ ...challenge, exp: now + 3_600 }, now)).toBe(false);
  });
});

describe("access cookie", () => {
  it("round-trips", () => {
    const body = encodeAccess(claims);
    expect(parseAccessCookie(serializeSigned(body, mac))).toEqual({ body, mac, claims });
  });
  it("rejects bodies that aren't claims", () => {
    expect(parseAccessCookie(`${encodeAccess({ ...claims, email: "nope" })}.${mac}`)).toBeNull();
    expect(parseAccessCookie(`${Buffer.from(JSON.stringify({ email: "a@b.co" })).toString("base64url")}.${mac}`)).toBeNull();
  });
  it("binds the MAC input to the grant", () => {
    expect(accessSigningInput("g1", "body")).not.toBe(accessSigningInput("g2", "body"));
  });
  it("lasts thirty days", () => {
    expect(accessValid(claims, claims.email, now + ACCESS_TTL_SECONDS)).toBe(true);
    expect(accessValid(claims, claims.email, now + ACCESS_TTL_SECONDS + 1)).toBe(false);
    expect(accessValid(claims, claims.email, now - 3_600)).toBe(false);
  });
  it("stops when the grant's email changes", () => {
    expect(accessValid(claims, "someone.else@fund.vc", now)).toBe(false);
  });
});
