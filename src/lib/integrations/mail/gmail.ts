/**
 * Gmail API (v1) response shapes RoundPath reads, the mapping to `MailMessage`, and the sync
 * cursor stored on the connection. With the gmail.metadata scope Gmail returns headers and
 * labels only; RoundPath asks for From, To, Cc and Subject. Pure.
 * @see https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages
 */
import { z } from "zod";
import { parseAddressList } from "./addresses";
import { headerValue, subjectSummary } from "./headers";
import type { MailMessage } from "./match";

/** Headers requested with `format=metadata`. */
export const GMAIL_METADATA_HEADERS = ["From", "To", "Cc", "Subject"] as const;

/** Mail in these labels is never outreach: unsent drafts, spam, deleted mail and chat logs. */
const SKIPPED_LABELS = new Set(["DRAFT", "SPAM", "TRASH", "CHAT"]);

const historyId = z.string().regex(/^\d+$/);

/** users.getProfile */
export const gmailProfileSchema = z.object({
  emailAddress: z.string().min(3),
  historyId,
});

/** users.messages.list: newest first, ids only. */
export const gmailMessageListSchema = z.object({
  messages: z.array(z.object({ id: z.string().min(1), threadId: z.string().optional() })).optional(),
  nextPageToken: z.string().min(1).optional(),
  resultSizeEstimate: z.number().optional(),
});

/** users.history.list with historyTypes=messageAdded. */
export const gmailHistoryListSchema = z.object({
  history: z
    .array(
      z.object({
        id: historyId,
        messagesAdded: z
          .array(z.object({ message: z.object({ id: z.string().min(1), labelIds: z.array(z.string()).optional() }) }))
          .optional(),
      }),
    )
    .optional(),
  nextPageToken: z.string().min(1).optional(),
  historyId,
});

/** users.messages.get with format=metadata. Fields outside these (such as the snippet) are dropped. */
export const gmailMessageSchema = z.object({
  id: z.string().min(1),
  labelIds: z.array(z.string()).optional(),
  /** Milliseconds since the epoch, as a string. */
  internalDate: z.string().regex(/^\d+$/),
  payload: z.object({ headers: z.array(z.object({ name: z.string(), value: z.string() })).optional() }).optional(),
});

export type GmailProfile = z.infer<typeof gmailProfileSchema>;
export type GmailMessageList = z.infer<typeof gmailMessageListSchema>;
export type GmailHistoryList = z.infer<typeof gmailHistoryListSchema>;
export type GmailMessage = z.infer<typeof gmailMessageSchema>;

function skipped(labelIds: readonly string[] | undefined): boolean {
  return (labelIds ?? []).some((label) => SKIPPED_LABELS.has(label));
}

/** The message as outreach input, or null for drafts, spam, trash and chats. */
export function mapGmailMessage(message: GmailMessage): MailMessage | null {
  if (skipped(message.labelIds)) return null;
  const headers = message.payload?.headers ?? [];
  return {
    externalId: message.id,
    from: parseAddressList(headerValue(headers, "From"))[0] ?? null,
    to: parseAddressList(headerValue(headers, "To")),
    cc: parseAddressList(headerValue(headers, "Cc")),
    subject: subjectSummary(headerValue(headers, "Subject")),
    occurredAt: new Date(Number(message.internalDate)),
    sentByMailbox: message.labelIds?.includes("SENT") ?? false,
  };
}

/** Ids of messages added in a history page, in order and without repeats; skipped labels left out. */
export function addedMessageIds(page: GmailHistoryList): string[] {
  const ids: string[] = [];
  for (const record of page.history ?? []) {
    for (const { message } of record.messagesAdded ?? []) {
      if (!skipped(message.labelIds) && !ids.includes(message.id)) ids.push(message.id);
    }
  }
  return ids;
}

/**
 * Where a Gmail sync stands. A first sync walks messages newest first back to `since`
 * (backfill), then follows the mailbox history from the history id read before it started.
 */
export const gmailCursorSchema = z.discriminatedUnion("phase", [
  z.object({
    phase: z.literal("backfill"),
    historyId,
    /** Oldest message date to log, ISO 8601. */
    since: z.iso.datetime(),
    pageToken: z.string().min(1).optional(),
  }),
  z.object({
    phase: z.literal("history"),
    historyId,
    pageToken: z.string().min(1).optional(),
  }),
]);
export type GmailCursor = z.infer<typeof gmailCursorSchema>;
