import { describe, expect, it } from "vitest";
import {
  OAUTH_STATE_TTL_SECONDS,
  hubspotSettingsPath,
  parseConnectOutcome,
  parseOAuthState,
  stateProblem,
  type OAuthState,
} from "./oauth-state";

const issuedAt = Date.parse("2026-12-14T10:00:00Z");
const state: OAuthState = {
  nonce: "n".repeat(43),
  userId: "user_1",
  workspaceId: "0b8a3c1e-8f4d-4f6a-9a51-2d3c4b5a6f70",
  slug: "northwind",
  issuedAt,
};

describe("OAuth state cookie", () => {
  it("parses only what RoundPath wrote", () => {
    expect(parseOAuthState(JSON.stringify(state))).toEqual(state);
    expect(parseOAuthState("not json")).toBeNull();
    expect(parseOAuthState(JSON.stringify({ ...state, nonce: "short" }))).toBeNull();
    expect(parseOAuthState(JSON.stringify({ ...state, workspaceId: "nope" }))).toBeNull();
  });

  it("accepts the same user within ten minutes", () => {
    expect(stateProblem(state, { userId: "user_1", now: issuedAt + 60_000 })).toBeNull();
    expect(stateProblem(state, { userId: "user_1", now: issuedAt + OAUTH_STATE_TTL_SECONDS * 1000 })).toBeNull();
  });

  it("rejects an expired state, one from the future and another user's", () => {
    expect(stateProblem(state, { userId: "user_1", now: issuedAt + OAUTH_STATE_TTL_SECONDS * 1000 + 1 })).toBe("expired");
    expect(stateProblem(state, { userId: "user_1", now: issuedAt - 5 * 60_000 })).toBe("expired");
    expect(stateProblem(state, { userId: "user_2", now: issuedAt + 1000 })).toBe("wrong_user");
  });
});

describe("connect outcomes", () => {
  it("reads only known outcomes from the query", () => {
    expect(parseConnectOutcome("connected")).toBe("connected");
    expect(parseConnectOutcome("hacked")).toBeNull();
    expect(parseConnectOutcome(["connected"])).toBeNull();
    expect(parseConnectOutcome(undefined)).toBeNull();
  });

  it("links back to the settings page", () => {
    expect(hubspotSettingsPath("northwind")).toBe("/w/northwind/settings/hubspot");
    expect(hubspotSettingsPath("northwind", "denied")).toBe("/w/northwind/settings/hubspot?hubspot=denied");
  });
});
