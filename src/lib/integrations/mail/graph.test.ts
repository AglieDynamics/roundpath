import { describe, expect, it } from "vitest";
import { graphCursorSchema, graphDeltaPageSchema, graphMailboxAddress, graphMeSchema, initialDeltaUrl, mapGraphMessage } from "./graph";

const nextLink = "https://graph.microsoft.com/v1.0/me/mailfolders('AQMkADNkNAAAgEMAAAA')/messages/delta?$skiptoken=GwcBoTmPuoTQWfcsAbkYM";
const deltaLink = "https://graph.microsoft.com/v1.0/me/mailfolders('AQMkADNkNAAAgEMAAAA')/messages/delta?$deltatoken=GwcBoTmPuoGNlgXgF1nyUNMXY";

/** A page of GET /me/mailFolders/inbox/messages/delta, as documented. */
const page = {
  "@odata.context": "https://graph.microsoft.com/v1.0/$metadata#Collection(message)",
  "@odata.nextLink": nextLink,
  value: [
    {
      "@odata.type": "#microsoft.graph.message",
      "@odata.etag": 'W/"CQAAABYAAAARn2vdzPx"',
      id: "AAMkADNkNAAAgWJAAA=",
      receivedDateTime: "2026-12-01T23:51:00Z",
      sentDateTime: "2026-12-01T23:50:56Z",
      subject: "Re: Acme seed round",
      isDraft: false,
      from: { emailAddress: { name: "Jane Partner", address: "Jane@NorthFund.vc" } },
      toRecipients: [{ emailAddress: { name: "Founder", address: "founder@acme.io" } }],
      ccRecipients: [{ emailAddress: { name: "Bob", address: "bob@southcap.com" } }, { emailAddress: { name: "No address" } }],
    },
    { "@odata.type": "#microsoft.graph.message", id: "AAMkADNkNAAAgWKAAA=", "@removed": { reason: "deleted" } },
  ],
};

describe("Graph responses", () => {
  it("accepts a delta page with a next link, and one with a delta link", () => {
    expect(graphDeltaPageSchema.parse(page).value).toHaveLength(2);
    expect(graphDeltaPageSchema.safeParse({ value: [], "@odata.deltaLink": deltaLink }).success).toBe(true);
  });

  it("refuses a page without either link, or with a link off Graph's delta endpoint", () => {
    expect(graphDeltaPageSchema.safeParse({ value: [] }).success).toBe(false);
    expect(graphDeltaPageSchema.safeParse({ value: [], "@odata.nextLink": "https://evil.example/v1.0/me/mailfolders/x/messages/delta" }).success).toBe(false);
    expect(graphDeltaPageSchema.safeParse({ value: [], "@odata.nextLink": "https://graph.microsoft.com/v1.0/me/drive/root/delta" }).success).toBe(false);
  });

  it("reads the mailbox address from /me, falling back to the sign-in name", () => {
    expect(graphMailboxAddress(graphMeSchema.parse({ mail: "Founder@Acme.io", userPrincipalName: "founder_acme.io#EXT#@x.onmicrosoft.com" }))).toBe("founder@acme.io");
    expect(graphMailboxAddress(graphMeSchema.parse({ mail: null, userPrincipalName: "founder@outlook.com", displayName: "Founder" }))).toBe("founder@outlook.com");
  });
});

describe("mapGraphMessage", () => {
  const [message, removed] = graphDeltaPageSchema.parse(page).value;

  it("maps an Inbox message by its received time", () => {
    expect(message && mapGraphMessage(message, "inbox")).toEqual({
      externalId: "AAMkADNkNAAAgWJAAA=",
      from: "jane@northfund.vc",
      to: ["founder@acme.io"],
      cc: ["bob@southcap.com"],
      subject: "Re: Acme seed round",
      occurredAt: new Date("2026-12-01T23:51:00Z"),
      sentByMailbox: false,
    });
  });

  it("maps a Sent Items message as sent by the mailbox, at its sent time", () => {
    expect(message && mapGraphMessage(message, "sentitems")).toMatchObject({ sentByMailbox: true, occurredAt: new Date("2026-12-01T23:50:56Z") });
  });

  it("skips removals and drafts", () => {
    expect(removed && mapGraphMessage(removed, "inbox")).toBeNull();
    const [draft] = graphDeltaPageSchema.parse({ ...page, value: [{ id: "d", isDraft: true, receivedDateTime: "2026-12-01T00:00:00Z" }] }).value;
    expect(draft && mapGraphMessage(draft, "inbox")).toBeNull();
  });
});

describe("delta cursor", () => {
  it("starts each folder with a receivedDateTime filter and the fields RoundPath reads", () => {
    const url = initialDeltaUrl("sentitems", new Date("2026-09-15T00:00:00Z"));
    expect(url.startsWith("https://graph.microsoft.com/v1.0/me/mailFolders/sentitems/messages/delta?$select=subject%2Cfrom%2C")).toBe(true);
    expect(decodeURIComponent(url)).toContain("$filter=receivedDateTime ge 2026-09-15T00:00:00.000Z");
    expect(url).not.toMatch(/body/i);
  });

  it("stores only Graph delta links", () => {
    expect(graphCursorSchema.safeParse({ inbox: deltaLink, sentitems: initialDeltaUrl("sentitems", new Date()) }).success).toBe(true);
    expect(graphCursorSchema.safeParse({ inbox: "https://graph.microsoft.com.evil.example/v1.0/me/mailfolders/x/messages/delta" }).success).toBe(false);
  });
});
