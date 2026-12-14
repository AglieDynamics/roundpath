/**
 * Which investors on the raise board a synced message is with, and in which direction.
 * Provider responses are mapped to `MailMessage` first (see gmail.ts and graph.ts). Pure.
 */
import type { OutreachDirection } from "@/lib/raise/outreach-kinds";
import { normalizeEmail } from "./addresses";

/** A message reduced to what outreach logging needs: addresses, subject and date. */
export type MailMessage = {
  /** The provider's message id. */
  externalId: string;
  from: string | null;
  to: string[];
  cc: string[];
  /** Already a one-line summary (see `subjectSummary`). */
  subject: string;
  occurredAt: Date;
  /** The provider filed it as sent from this mailbox (Gmail's SENT label, Outlook's Sent Items). */
  sentByMailbox: boolean;
};

/** Raise board investors by contact email. Rows sharing an address keep their given order. */
export type ContactIndex = ReadonlyMap<string, readonly string[]>;

/**
 * The investors a mailbox may match, by address: only addresses its owner confirmed, since
 * any member can type a contact email on the board.
 */
export function indexContacts(rows: readonly { id: string; contactEmail: string | null }[], confirmed: readonly string[]): ContactIndex {
  const allowed = new Set(confirmed);
  const index = new Map<string, string[]>();
  for (const row of rows) {
    const email = normalizeEmail(row.contactEmail);
    if (!email || !allowed.has(email)) continue;
    const ids = index.get(email);
    if (ids) ids.push(row.id);
    else index.set(email, [row.id]);
  }
  return index;
}

export type OutreachMatch = {
  raiseInvestorId: string;
  /** Inbound when the investor sent it, outbound when the founder did, null for a third party's message. */
  direction: OutreachDirection | null;
};

/**
 * The investors a message is with: its sender first, then To, then Cc. The mailbox's own
 * address never counts as an investor, even if it was typed in as a contact email.
 */
export function matchMessage(message: MailMessage, contacts: ContactIndex, mailbox: string): OutreachMatch[] {
  const own = normalizeEmail(mailbox);
  const fromFounder = message.sentByMailbox || (message.from !== null && message.from === own);
  const matches: OutreachMatch[] = [];
  const seen = new Set<string>();
  const addresses = [message.from, ...message.to, ...message.cc];
  for (const address of addresses) {
    if (!address || address === own) continue;
    for (const raiseInvestorId of contacts.get(address) ?? []) {
      if (seen.has(raiseInvestorId)) continue;
      seen.add(raiseInvestorId);
      const direction = address === message.from ? "inbound" : fromFounder ? "outbound" : null;
      matches.push({ raiseInvestorId, direction });
    }
  }
  return matches;
}
