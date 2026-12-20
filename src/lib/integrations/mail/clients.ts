import "server-only";
import {
  exchangeGoogleCode,
  GMAIL_SCOPE,
  gmailAuthorizationUrl,
  gmailProfile,
  googleCredentials,
  refreshGoogleToken,
  revokeGoogleToken,
} from "@/lib/integrations/google";
import {
  exchangeMicrosoftCode,
  graphMe,
  microsoftCredentials,
  OUTLOOK_REQUIRED_SCOPES,
  outlookAuthorizationUrl,
  refreshMicrosoftToken,
} from "@/lib/integrations/microsoft";
import { normalizeEmail } from "./addresses";
import { graphMailboxAddress } from "./graph";
import { MAIL_PROVIDERS, type MailProvider } from "./providers";
import type { TokenResponse } from "./tokens";

/** What connecting, refreshing and disconnecting a mailbox needs from each provider. */
export type MailOAuthClient = {
  configured: () => boolean;
  /** Scopes the token response must list as granted. */
  requiredScopes: readonly string[];
  authorizationUrl: (input: { state: string; codeChallenge: string; redirectUri: string; loginHint: string }) => string;
  exchangeCode: (input: { code: string; codeVerifier: string; redirectUri: string }) => Promise<TokenResponse>;
  refresh: (refreshToken: string) => Promise<TokenResponse>;
  /** Revokes the grant at the provider; null where the provider has no revoke for apps. */
  revoke: ((token: string) => Promise<void>) | null;
  /** The connected mailbox's address and display name. */
  mailbox: (accessToken: string) => Promise<{ address: string | null; label: string | null }>;
};

export const MAIL_CLIENTS: Record<MailProvider, MailOAuthClient> = {
  google: {
    configured: () => googleCredentials() !== null,
    requiredScopes: [GMAIL_SCOPE],
    authorizationUrl: gmailAuthorizationUrl,
    exchangeCode: exchangeGoogleCode,
    refresh: refreshGoogleToken,
    revoke: revokeGoogleToken,
    mailbox: async (accessToken) => ({ address: normalizeEmail((await gmailProfile(accessToken)).emailAddress), label: null }),
  },
  microsoft: {
    configured: () => microsoftCredentials() !== null,
    requiredScopes: OUTLOOK_REQUIRED_SCOPES,
    authorizationUrl: outlookAuthorizationUrl,
    exchangeCode: exchangeMicrosoftCode,
    refresh: refreshMicrosoftToken,
    revoke: null,
    mailbox: async (accessToken) => {
      const me = await graphMe(accessToken);
      return { address: graphMailboxAddress(me), label: me.displayName ?? null };
    },
  },
};

/** Mailbox providers whose OAuth app is configured on this server. */
export function configuredMailProviders(): MailProvider[] {
  return MAIL_PROVIDERS.filter((provider) => MAIL_CLIENTS[provider].configured());
}
