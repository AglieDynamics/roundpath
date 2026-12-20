import { describe, expect, it } from "vitest";
import {
  addedMessageIds,
  gmailCursorSchema,
  gmailHistoryListSchema,
  gmailMessageListSchema,
  gmailMessageSchema,
  gmailProfileSchema,
  mapGmailMessage,
} from "./gmail";

/** users.messages.get?format=metadata, as documented (snippet and size included, then dropped). */
const metadataResponse = {
  id: "18c2f0a1b2c3d4e5",
  threadId: "18c2f0a1b2c3d4e5",
  labelIds: ["INBOX", "UNREAD", "CATEGORY_PERSONAL"],
  snippet: "Thanks for the deck, we would like to",
  payload: {
    partId: "",
    mimeType: "multipart/alternative",
    filename: "",
    headers: [
      { name: "From", value: "Jane Partner <Jane@NorthFund.vc>" },
      { name: "To", value: "Founder <founder@acme.io>" },
      { name: "Cc", value: '"Smith, Bob" <bob@southcap.com>' },
      { name: "Subject", value: "Re: =?UTF-8?Q?Acme_seed_round?=" },
    ],
  },
  sizeEstimate: 5123,
  historyId: "123456",
  internalDate: "1764583200000",
};

describe("Gmail responses", () => {
  it("accepts users.getProfile and users.messages.list", () => {
    expect(gmailProfileSchema.parse({ emailAddress: "founder@acme.io", messagesTotal: 10, threadsTotal: 8, historyId: "123456" })).toEqual({
      emailAddress: "founder@acme.io",
      historyId: "123456",
    });
    const list = gmailMessageListSchema.parse({ messages: [{ id: "a", threadId: "t" }], nextPageToken: "p2", resultSizeEstimate: 201 });
    expect(list.messages?.map((m) => m.id)).toEqual(["a"]);
    expect(gmailMessageListSchema.parse({ resultSizeEstimate: 0 }).messages).toBeUndefined();
  });

  it("drops fields RoundPath doesn't read, such as the snippet", () => {
    expect(gmailMessageSchema.parse(metadataResponse)).not.toHaveProperty("snippet");
  });

  it("rejects a message without a numeric internal date", () => {
    expect(gmailMessageSchema.safeParse({ ...metadataResponse, internalDate: "yesterday" }).success).toBe(false);
  });
});

describe("mapGmailMessage", () => {
  it("maps headers, labels and the internal date", () => {
    expect(mapGmailMessage(gmailMessageSchema.parse(metadataResponse))).toEqual({
      externalId: "18c2f0a1b2c3d4e5",
      from: "jane@northfund.vc",
      to: ["founder@acme.io"],
      cc: ["bob@southcap.com"],
      subject: "Re: Acme seed round",
      occurredAt: new Date(1764583200000),
      sentByMailbox: false,
    });
  });

  it("marks sent mail and skips drafts, spam, trash and chats", () => {
    const sent = gmailMessageSchema.parse({ ...metadataResponse, labelIds: ["SENT"] });
    expect(mapGmailMessage(sent)?.sentByMailbox).toBe(true);
    for (const label of ["DRAFT", "SPAM", "TRASH", "CHAT"]) {
      expect(mapGmailMessage(gmailMessageSchema.parse({ ...metadataResponse, labelIds: [label] }))).toBeNull();
    }
  });

  it("copes with a message without headers", () => {
    const bare = mapGmailMessage(gmailMessageSchema.parse({ id: "x", internalDate: "0" }));
    expect(bare).toMatchObject({ from: null, to: [], cc: [], subject: "No subject" });
  });
});

describe("addedMessageIds", () => {
  it("lists added messages once each, without drafts or spam", () => {
    const page = gmailHistoryListSchema.parse({
      history: [
        { id: "1234", messages: [{ id: "m1", threadId: "t1" }], messagesAdded: [{ message: { id: "m1", threadId: "t1", labelIds: ["INBOX", "UNREAD"] } }] },
        { id: "1235", messagesAdded: [{ message: { id: "d1", threadId: "t2", labelIds: ["DRAFT"] } }] },
        { id: "1236", messagesAdded: [{ message: { id: "m1", threadId: "t1", labelIds: ["INBOX"] } }, { message: { id: "m2", threadId: "t3" } }] },
        { id: "1237", labelsAdded: [{ message: { id: "m3" }, labelIds: ["STARRED"] }] },
      ],
      historyId: "1240",
    });
    expect(addedMessageIds(page)).toEqual(["m1", "m2"]);
    expect(addedMessageIds(gmailHistoryListSchema.parse({ historyId: "1240" }))).toEqual([]);
  });
});

describe("gmailCursorSchema", () => {
  it("accepts both phases and refuses anything else", () => {
    expect(gmailCursorSchema.safeParse({ phase: "backfill", historyId: "1", since: "2026-09-15T00:00:00.000Z", pageToken: "p" }).success).toBe(true);
    expect(gmailCursorSchema.safeParse({ phase: "history", historyId: "99" }).success).toBe(true);
    expect(gmailCursorSchema.safeParse({ phase: "history", historyId: "abc" }).success).toBe(false);
    expect(gmailCursorSchema.safeParse({ inbox: "https://graph.microsoft.com/v1.0/me" }).success).toBe(false);
  });
});
