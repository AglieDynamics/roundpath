/**
 * Microsoft Graph (v1.0) response shapes RoundPath reads for Outlook, the mapping to
 * `MailMessage`, and the delta cursor stored on the connection. With Mail.ReadBasic, Graph
 * never returns a body or attachments; RoundPath selects only addresses, subject and dates.
 * Pure.
 * @see https://learn.microsoft.com/en-us/graph/api/message-delta
 */
import { z } from "zod";
import { normalizeEmail } from "./addresses";
import { subjectSummary } from "./headers";
import type { MailMessage } from "./match";

/** Folders synced, by their well-known Graph names. */
export const OUTLOOK_FOLDERS = ["inbox", "sentitems"] as const;
export type OutlookFolder = (typeof OUTLOOK_FOLDERS)[number];

const GRAPH_ORIGIN = "https://graph.microsoft.com";
export const GRAPH_BASE_URL = `${GRAPH_ORIGIN}/v1.0`;
export const GRAPH_MESSAGE_FIELDS = ["subject", "from", "toRecipients", "ccRecipients", "receivedDateTime", "sentDateTime", "isDraft"] as const;

/**
 * Next and delta links are followed as given (Graph rewrites the folder to its id, e.g.
 * `/me/mailfolders('AQMk…')/messages/delta?$skiptoken=…`), and the access token goes with
 * them, so they must stay on Graph's own delta endpoint.
 */
const deltaLink = z.url().refine((value) => {
  const url = new URL(value);
  return url.origin === GRAPH_ORIGIN && url.pathname.toLowerCase().startsWith("/v1.0/me/mailfolders") && url.pathname.endsWith("/messages/delta");
}, "Not a Graph delta link");

/** GET /me */
export const graphMeSchema = z.object({
  mail: z.string().nullish(),
  userPrincipalName: z.string().min(3),
  displayName: z.string().nullish(),
});

const recipient = z.object({ emailAddress: z.object({ address: z.string().nullish(), name: z.string().nullish() }) });
const dateTime = z.iso.datetime({ offset: true }).nullish();

const graphMessageSchema = z.object({
  id: z.string().min(1),
  subject: z.string().nullish(),
  from: recipient.nullish(),
  toRecipients: z.array(recipient).nullish(),
  ccRecipients: z.array(recipient).nullish(),
  receivedDateTime: dateTime,
  sentDateTime: dateTime,
  isDraft: z.boolean().nullish(),
});
/** A message deleted or moved out of the folder since the last round. */
const graphRemovedSchema = z.object({ id: z.string().min(1), "@removed": z.object({ reason: z.string() }) });

/** One page of GET /me/mailFolders/{folder}/messages/delta: a next link while more pages follow, then a delta link. */
export const graphDeltaPageSchema = z
  .object({
    value: z.array(z.union([graphRemovedSchema, graphMessageSchema])),
    "@odata.nextLink": deltaLink.optional(),
    "@odata.deltaLink": deltaLink.optional(),
  })
  .refine((page) => Boolean(page["@odata.nextLink"] ?? page["@odata.deltaLink"]), "A delta page carries a next or delta link");

export type GraphMe = z.infer<typeof graphMeSchema>;
export type GraphDeltaPage = z.infer<typeof graphDeltaPageSchema>;
type GraphItem = GraphDeltaPage["value"][number];

/** The mailbox address: `mail`, or the sign-in name for accounts without one. */
export function graphMailboxAddress(me: GraphMe): string | null {
  return normalizeEmail(me.mail) ?? normalizeEmail(me.userPrincipalName);
}

function addresses(list: readonly z.infer<typeof recipient>[] | null | undefined): string[] {
  const out: string[] = [];
  for (const r of list ?? []) {
    const email = normalizeEmail(r.emailAddress.address);
    if (email && !out.includes(email)) out.push(email);
  }
  return out;
}

/** The message as outreach input, or null for removals, drafts and messages without a date. */
export function mapGraphMessage(item: GraphItem, folder: OutlookFolder): MailMessage | null {
  if ("@removed" in item || item.isDraft) return null;
  const sent = folder === "sentitems";
  const when = sent ? (item.sentDateTime ?? item.receivedDateTime) : (item.receivedDateTime ?? item.sentDateTime);
  if (!when) return null;
  return {
    externalId: item.id,
    from: normalizeEmail(item.from?.emailAddress.address),
    to: addresses(item.toRecipients),
    cc: addresses(item.ccRecipients),
    subject: subjectSummary(item.subject),
    occurredAt: new Date(when),
    sentByMailbox: sent,
  };
}

/** The first delta request for a folder: only mail received since `since`. */
export function initialDeltaUrl(folder: OutlookFolder, since: Date): string {
  const select = encodeURIComponent(GRAPH_MESSAGE_FIELDS.join(","));
  const filter = encodeURIComponent(`receivedDateTime ge ${since.toISOString()}`);
  return `${GRAPH_BASE_URL}/me/mailFolders/${folder}/messages/delta?$select=${select}&$filter=${filter}`;
}

/** Per folder: the next page to fetch, or the delta link to resume from. */
export const graphCursorSchema = z.object({
  inbox: deltaLink.optional(),
  sentitems: deltaLink.optional(),
});
export type GraphCursor = z.infer<typeof graphCursorSchema>;
