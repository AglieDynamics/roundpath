import { describe, expect, it } from "vitest";
import { SOCIAL_SIGN_IN_ERROR, socialSignInError } from "./social-sign-in";

describe("socialSignInError", () => {
  it("is null without a code", () => {
    expect(socialSignInError(null)).toBeNull();
    expect(socialSignInError("")).toBeNull();
  });

  it("explains RoundPath's own refusals", () => {
    expect(socialSignInError(SOCIAL_SIGN_IN_ERROR.twoFactor)).toMatch(/two-factor/);
    expect(socialSignInError(SOCIAL_SIGN_IN_ERROR.unverifiedEmail)).toMatch(/email and password/);
  });

  it("explains Better Auth's linking refusal and a cancelled consent", () => {
    expect(socialSignInError("account_not_linked")).toMatch(/already exists/);
    expect(socialSignInError("access_denied")).toMatch(/cancelled/);
  });

  it("falls back to a general message for other codes", () => {
    expect(socialSignInError("state_mismatch")).toMatch(/couldn’t finish signing you in/);
  });
});
