import { describe, expect, it } from "vitest";
import { indexContacts, matchMessage, type MailMessage } from "./match";

const mailbox = "founder@acme.io";
const rows = [
  { id: "inv-jane", contactEmail: "Jane@NorthFund.vc" },
  { id: "inv-bob", contactEmail: "bob@southcap.com" },
  { id: "inv-jane-old-round", contactEmail: "jane@northfund.vc" },
  { id: "inv-none", contactEmail: null },
  { id: "inv-self", contactEmail: "founder@acme.io" },
  { id: "inv-unconfirmed", contactEmail: "set-by-teammate@else.com" },
];
const contacts = indexContacts(rows, ["jane@northfund.vc", "bob@southcap.com", "founder@acme.io"]);

function message(overrides: Partial<MailMessage>): MailMessage {
  return {
    externalId: "m1",
    from: mailbox,
    to: [],
    cc: [],
    subject: "Acme seed round",
    occurredAt: new Date("2026-12-01T10:00:00Z"),
    sentByMailbox: false,
    ...overrides,
  };
}

describe("indexContacts", () => {
  it("indexes normalized emails, keeping row order for shared addresses", () => {
    expect(contacts.get("jane@northfund.vc")).toEqual(["inv-jane", "inv-jane-old-round"]);
    expect(contacts.has("")).toBe(false);
  });

  it("leaves out addresses the mailbox owner hasn’t confirmed", () => {
    expect(contacts.has("set-by-teammate@else.com")).toBe(false);
    expect(indexContacts(rows, []).size).toBe(0);
  });
});

describe("matchMessage", () => {
  it("marks an investor's email to the founder as inbound", () => {
    expect(matchMessage(message({ from: "jane@northfund.vc", to: [mailbox] }), contacts, mailbox)).toEqual([
      { raiseInvestorId: "inv-jane", direction: "inbound" },
      { raiseInvestorId: "inv-jane-old-round", direction: "inbound" },
    ]);
  });

  it("marks the founder's email as outbound, by address or by the sent label", () => {
    expect(matchMessage(message({ to: ["bob@southcap.com"] }), contacts, mailbox)).toEqual([{ raiseInvestorId: "inv-bob", direction: "outbound" }]);
    expect(matchMessage(message({ from: "alias@acme.io", sentByMailbox: true, cc: ["bob@southcap.com"] }), contacts, mailbox)).toEqual([
      { raiseInvestorId: "inv-bob", direction: "outbound" },
    ]);
  });

  it("orders matches sender first, then To, then Cc", () => {
    const matches = matchMessage(message({ from: "bob@southcap.com", to: [mailbox], cc: ["jane@northfund.vc"] }), contacts, mailbox);
    expect(matches.map((m) => m.raiseInvestorId)).toEqual(["inv-bob", "inv-jane", "inv-jane-old-round"]);
    expect(matches[1]?.direction).toBeNull();
  });

  it("leaves direction unset for a third party's message", () => {
    expect(matchMessage(message({ from: "intro@friend.com", to: ["jane@northfund.vc", mailbox] }), contacts, mailbox)[0]).toEqual({
      raiseInvestorId: "inv-jane",
      direction: null,
    });
  });

  it("never logs mail with an address the owner hasn’t confirmed", () => {
    expect(matchMessage(message({ to: ["set-by-teammate@else.com"] }), contacts, mailbox)).toEqual([]);
  });

  it("never treats the mailbox itself as an investor, and ignores unknown addresses", () => {
    expect(matchMessage(message({ to: ["someone@else.com"] }), contacts, mailbox)).toEqual([]);
    expect(matchMessage(message({ from: "someone@else.com", to: [mailbox] }), contacts, "Founder@Acme.io")).toEqual([]);
  });
});
