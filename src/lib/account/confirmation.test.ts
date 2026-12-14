import { describe, expect, it } from "vitest";
import { accountReauth, confirmsEmail, confirmsWorkspaceName } from "./confirmation";

describe("deletion confirmation", () => {
  it("accepts the email in any case, with stray spaces", () => {
    expect(confirmsEmail("  Ana@Founder.TEST ", "ana@founder.test")).toBe(true);
    expect(confirmsEmail("ana@founder.tes", "ana@founder.test")).toBe(false);
    expect(confirmsEmail("", "ana@founder.test")).toBe(false);
  });

  it("needs the workspace name exactly", () => {
    expect(confirmsWorkspaceName(" Acme Robotics ", "Acme Robotics")).toBe(true);
    expect(confirmsWorkspaceName("acme robotics", "Acme Robotics")).toBe(false);
    expect(confirmsWorkspaceName("", "Acme Robotics")).toBe(false);
  });
});

describe("re-authentication before deleting an account", () => {
  const now = new Date("2026-12-14T12:00:00Z");
  const minutesAgo = (n: number) => new Date(now.getTime() - n * 60_000);

  it("asks for the password whenever the account has one, however recent the sign-in", () => {
    expect(accountReauth({ hasPassword: true, signedInAt: minutesAgo(1), now })).toBe("password");
    expect(accountReauth({ hasPassword: true, signedInAt: minutesAgo(600), now })).toBe("password");
  });

  it("lets a social sign-in from the last 10 minutes through", () => {
    expect(accountReauth({ hasPassword: false, signedInAt: minutesAgo(0), now })).toBe("recent_sign_in");
    expect(accountReauth({ hasPassword: false, signedInAt: minutesAgo(9.9), now })).toBe("recent_sign_in");
  });

  it("asks an older social sign-in to sign in again", () => {
    expect(accountReauth({ hasPassword: false, signedInAt: minutesAgo(10), now })).toBe("sign_in_again");
    expect(accountReauth({ hasPassword: false, signedInAt: minutesAgo(60 * 24), now })).toBe("sign_in_again");
  });

  it("asks to sign in again when the sign-in time is unknown or in the future", () => {
    expect(accountReauth({ hasPassword: false, signedInAt: null, now })).toBe("sign_in_again");
    expect(accountReauth({ hasPassword: false, signedInAt: new Date(now.getTime() + 60_000), now })).toBe("sign_in_again");
  });
});
