import { describe, expect, it } from "vitest";
import { CONNECT_ERRORS, connectionsNotice } from "./notices";

describe("connectionsNotice", () => {
  it("is empty without a known code", () => {
    expect(connectionsNotice({})).toBeNull();
    expect(connectionsNotice({ error: "made_up" })).toBeNull();
    expect(connectionsNotice({ connected: "hubspot" })).toBeNull();
  });

  it("confirms a connection", () => {
    expect(connectionsNotice({ connected: "google" })).toEqual({
      tone: "ok",
      text: "Gmail is connected. Tick the investors it should log below; for each one you tick, it looks back 90 days in the background.",
    });
  });

  it("explains every connect error, naming the mailbox", () => {
    for (const error of CONNECT_ERRORS) {
      const notice = connectionsNotice({ error, provider: "microsoft" });
      expect(notice?.tone).toBe("error");
      expect(notice?.text.length).toBeGreaterThan(20);
    }
    expect(connectionsNotice({ error: "denied", provider: "microsoft" })?.text).toContain("Outlook");
  });

  it("reports how a disconnect went at the provider", () => {
    expect(connectionsNotice({ disconnected: "google", revoke: "revoked" })?.tone).toBe("ok");
    expect(connectionsNotice({ disconnected: "google", revoke: "not_confirmed" })?.text).toContain("third-party access");
    expect(connectionsNotice({ disconnected: "microsoft", revoke: "manual" })?.text).toContain("app permissions");
  });
});
