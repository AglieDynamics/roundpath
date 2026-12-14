/**
 * Outcomes of connecting and disconnecting a mailbox, passed back to the connections page as
 * short codes in the query string and turned into messages here. Safe for client and server.
 */
import { isMailProvider, MAILBOX_LABEL } from "./providers";

export const CONNECT_ERRORS = ["expired", "denied", "scope", "one_mailbox", "not_allowed", "wrong_user", "failed"] as const;
export type ConnectError = (typeof CONNECT_ERRORS)[number];

/** Whether the provider confirmed the revoke on disconnect; Microsoft has no revoke for apps. */
export const REVOKE_RESULTS = ["revoked", "not_confirmed", "manual"] as const;
export type RevokeResult = (typeof REVOKE_RESULTS)[number];

export type ConnectionsQuery = {
  connected?: string;
  error?: string;
  provider?: string;
  disconnected?: string;
  revoke?: string;
};

export type ConnectionsNotice = { tone: "ok" | "warn" | "error"; text: string };

function connectErrorText(error: ConnectError, mailbox: string): string {
  switch (error) {
    case "expired":
      return `Connecting ${mailbox} took longer than 10 minutes, or started in another browser. Start again.`;
    case "denied":
      return `You didn’t allow access, so ${mailbox} wasn’t connected.`;
    case "scope":
      return `RoundPath needs permission to read email headers. Connect ${mailbox} again and keep that permission ticked.`;
    case "one_mailbox":
      return "You already have a mailbox connected in this workspace. Disconnect it before connecting another.";
    case "not_allowed":
      return "Connecting a mailbox needs Founder Pro and member access to this workspace.";
    case "wrong_user":
      return "You’re signed in as a different person from the one who started connecting. Start again from this account.";
    case "failed":
      return `We couldn’t finish connecting ${mailbox}. Try again in a moment.`;
  }
}

function isOneOf<T extends string>(values: readonly T[], value: string | undefined): value is T {
  return value !== undefined && (values as readonly string[]).includes(value);
}

/** The message for the page's query string, or null when it carries none. */
export function connectionsNotice(query: ConnectionsQuery): ConnectionsNotice | null {
  const provider = query.provider ?? query.connected ?? query.disconnected;
  const mailbox = provider && isMailProvider(provider) ? MAILBOX_LABEL[provider] : "your mailbox";

  if (isOneOf(CONNECT_ERRORS, query.error)) return { tone: "error", text: connectErrorText(query.error, mailbox) };
  if (query.connected && isMailProvider(query.connected)) {
    return {
      tone: "ok",
      text: `${mailbox} is connected. Tick the investors it should log below; for each one you tick, it looks back 90 days in the background.`,
    };
  }
  if (query.disconnected && isMailProvider(query.disconnected)) {
    if (query.revoke === "revoked") return { tone: "ok", text: `${mailbox} is disconnected and its access is revoked.` };
    if (query.revoke === "manual") {
      return {
        tone: "warn",
        text: `${mailbox} is disconnected and RoundPath deleted its access. Microsoft doesn’t let apps revoke their own access, so also remove RoundPath from your Microsoft account’s app permissions.`,
      };
    }
    return {
      tone: "warn",
      text: `${mailbox} is disconnected and RoundPath deleted its access, but Google didn’t confirm the revoke. Remove RoundPath from your Google account’s third-party access to be sure.`,
    };
  }
  return null;
}
