import { describe, expect, it } from "vitest";
import {
  SUBMITTER_COOKIE_MAX_AGE_SECONDS,
  SUBMITTER_COOKIE_MAX_IDS,
  encodeSubmitterBody,
  parseSubmitterCookie,
  serializeSubmitterCookie,
  submitterClaimsFresh,
  submitterSigningInput,
  withSubmittedUpdate,
} from "./updates-cookie";

const ID_A = "0b6f3a8e-2d4c-4f6a-9b1e-7c5d3e2f1a0b";
const ID_B = "5d2c1b0a-9e8f-4a7b-8c6d-5e4f3a2b1c0d";
const MAC = "a".repeat(64);

describe("submitter cookie", () => {
  it("round-trips claims", () => {
    const claims = { ids: [ID_A], iat: 1_800_000_000 };
    const body = encodeSubmitterBody(claims);
    expect(parseSubmitterCookie(serializeSubmitterCookie(body, MAC))).toEqual({ body, mac: MAC, claims });
  });

  it("rejects malformed values", () => {
    expect(parseSubmitterCookie("")).toBeNull();
    expect(parseSubmitterCookie(`nobody.${MAC}`)).toBeNull();
    expect(parseSubmitterCookie(`${encodeSubmitterBody({ ids: [ID_A], iat: 1 })}.short`)).toBeNull();
    const badIds = Buffer.from(JSON.stringify({ ids: ["not-a-uuid"], iat: 1 })).toString("base64url");
    expect(parseSubmitterCookie(`${badIds}.${MAC}`)).toBeNull();
  });

  it("binds the signature to the company", () => {
    expect(submitterSigningInput("c1", "body")).not.toBe(submitterSigningInput("c2", "body"));
  });

  it("expires with the edit window", () => {
    const now = 1_800_000_000;
    expect(submitterClaimsFresh({ ids: [], iat: now - SUBMITTER_COOKIE_MAX_AGE_SECONDS }, now)).toBe(true);
    expect(submitterClaimsFresh({ ids: [], iat: now - SUBMITTER_COOKIE_MAX_AGE_SECONDS - 1 }, now)).toBe(false);
    expect(submitterClaimsFresh({ ids: [], iat: now + 3_600 }, now)).toBe(false);
  });

  it("keeps the newest updates first, without duplicates, and bounded", () => {
    expect(withSubmittedUpdate({ ids: [ID_A, ID_B], iat: 1 }, ID_B, 5)).toEqual({ ids: [ID_B, ID_A], iat: 5 });
    expect(withSubmittedUpdate(null, ID_A, 5)).toEqual({ ids: [ID_A], iat: 5 });
    const many = Array.from(
      { length: SUBMITTER_COOKIE_MAX_IDS },
      (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    );
    expect(withSubmittedUpdate({ ids: many, iat: 1 }, ID_A, 5).ids).toHaveLength(SUBMITTER_COOKIE_MAX_IDS);
  });
});
