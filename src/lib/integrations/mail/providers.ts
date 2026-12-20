/**
 * The mailbox providers RoundPath can read outreach from, and how each shows in the app.
 * Safe for client and server.
 */
import type { outreachSource } from "@/db/schema/enums";

export const MAIL_PROVIDERS = ["google", "microsoft"] as const;
export type MailProvider = (typeof MAIL_PROVIDERS)[number];

/** The product people know: "Gmail" for a Google mailbox, "Outlook" for a Microsoft one. */
export const MAILBOX_LABEL: Record<MailProvider, string> = { google: "Gmail", microsoft: "Outlook" };

/** The outreach `source` a provider's messages are logged under. */
export const OUTREACH_SOURCE: Record<MailProvider, Exclude<(typeof outreachSource.enumValues)[number], "manual">> = {
  google: "gmail",
  microsoft: "outlook",
};

export function isMailProvider(value: string): value is MailProvider {
  return (MAIL_PROVIDERS as readonly string[]).includes(value);
}
