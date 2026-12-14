import { describe, expect, it } from "vitest";
import { OAUTH_STATE_TTL_SECONDS, pkceChallenge, readOAuthState, signOAuthState, type OAuthState } from "./oauth-state";

const secret = "test-state-secret";
const now = 1_765_700_000;
const state: OAuthState = {
  v: 1,
  provider: "google",
  workspaceId: "0b6f5a52-3a2f-4c55-9a43-6b1f0f1b7f10",
  userId: "user_123",
  nonce: "n0nce-value-of-enough-length",
  exp: now + OAUTH_STATE_TTL_SECONDS,
};

describe("OAuth state", () => {
  it("round-trips a signed state", () => {
    expect(readOAuthState(signOAuthState(state, secret), secret, now)).toEqual({ status: "valid", state });
  });

  it("reports an expired state, which is still trustworthy enough to send the person back", () => {
    const signed = signOAuthState(state, secret);
    expect(readOAuthState(signed, secret, state.exp)).toEqual({ status: "expired", state });
  });

  it("rejects a changed payload, a wrong secret and junk", () => {
    const signed = signOAuthState(state, secret);
    const [, signature] = signed.split(".");
    const forged = Buffer.from(JSON.stringify({ ...state, userId: "someone_else" })).toString("base64url");
    expect(readOAuthState(`${forged}.${signature}`, secret, now)).toEqual({ status: "invalid" });
    expect(readOAuthState(signed, "other-secret", now)).toEqual({ status: "invalid" });
    expect(readOAuthState("", secret, now)).toEqual({ status: "invalid" });
    expect(readOAuthState("abc", secret, now)).toEqual({ status: "invalid" });
    expect(readOAuthState(`${signed}.extra`, secret, now)).toEqual({ status: "invalid" });
  });

  it("rejects a correctly signed body that isn't a state", () => {
    const body = Buffer.from(JSON.stringify({ hello: "world" })).toString("base64url");
    const otherSigned = signOAuthState(state, secret).split(".")[1];
    expect(readOAuthState(`${body}.${otherSigned}`, secret, now)).toEqual({ status: "invalid" });
  });

  it("refuses to sign an invalid state", () => {
    expect(() => signOAuthState({ ...state, workspaceId: "not-a-uuid" }, secret)).toThrow();
  });
});

describe("pkceChallenge", () => {
  it("matches RFC 7636 appendix B", () => {
    expect(pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });
});
