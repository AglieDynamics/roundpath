import "server-only";
import { z } from "zod";
import { env } from "@/lib/env";
import { ProviderError, tokenFailure } from "@/lib/integrations/mail/errors";
import {
  GMAIL_METADATA_HEADERS,
  gmailHistoryListSchema,
  gmailMessageListSchema,
  gmailMessageSchema,
  gmailProfileSchema,
  type GmailHistoryList,
  type GmailMessage,
  type GmailMessageList,
  type GmailProfile,
} from "@/lib/integrations/mail/gmail";
import { bearer, formPost, providerJson } from "@/lib/integrations/mail/provider-http";
import { tokenResponseSchema, type TokenResponse } from "@/lib/integrations/mail/tokens";

/**
 * Google: the OAuth client behind "Sign in with Google" (Better Auth, identity scopes) and
 * Gmail outreach sync (RoundPath's own flow, headers-only Gmail scope), plus the Gmail calls
 * the sync makes. Tokens are passed in and never logged.
 */

export type OAuthCredentials = { clientId: string; clientSecret: string };

/** The Google OAuth client, or null until both its id and secret are configured. */
export function googleCredentials(): OAuthCredentials | null {
  const clientId = env.GOOGLE_CLIENT_ID;
  const clientSecret = env.GOOGLE_CLIENT_SECRET;
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

function requireCredentials(): OAuthCredentials {
  const credentials = googleCredentials();
  if (!credentials) throw new Error("Google OAuth is not configured (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET)");
  return credentials;
}

/** Headers and labels only: Gmail never returns a body or attachment under this scope. */
export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.metadata";

const AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const GMAIL_URL = "https://gmail.googleapis.com/gmail/v1/users/me";
const TOKEN_SERVICE = "Google sign-in";
const GMAIL_SERVICE = "Gmail";

type AuthorizationInput = { state: string; codeChallenge: string; redirectUri: string; loginHint: string };

/** Google's consent screen for Gmail, asking for a refresh token (offline access) every time. */
export function gmailAuthorizationUrl({ state, codeChallenge, redirectUri, loginHint }: AuthorizationInput): string {
  const params = new URLSearchParams({
    client_id: requireCredentials().clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GMAIL_SCOPE,
    access_type: "offline",
    // Consent each time, so Google always issues a refresh token (it omits one on repeat grants).
    prompt: "consent",
    login_hint: loginHint,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });
  return `${AUTHORIZE_URL}?${params.toString()}`;
}

export async function exchangeGoogleCode(input: { code: string; codeVerifier: string; redirectUri: string }): Promise<TokenResponse> {
  const { clientId, clientSecret } = requireCredentials();
  return providerJson({
    service: TOKEN_SERVICE,
    url: TOKEN_URL,
    schema: tokenResponseSchema,
    classify: tokenFailure,
    init: formPost({
      grant_type: "authorization_code",
      code: input.code,
      code_verifier: input.codeVerifier,
      redirect_uri: input.redirectUri,
      client_id: clientId,
      client_secret: clientSecret,
    }),
  });
}

export async function refreshGoogleToken(refreshToken: string): Promise<TokenResponse> {
  const { clientId, clientSecret } = requireCredentials();
  return providerJson({
    service: TOKEN_SERVICE,
    url: TOKEN_URL,
    schema: tokenResponseSchema,
    classify: tokenFailure,
    init: formPost({ grant_type: "refresh_token", refresh_token: refreshToken, client_id: clientId, client_secret: clientSecret }),
  });
}

/**
 * Revokes the grant (a refresh token revokes the whole grant). A token Google no longer
 * knows counts as revoked.
 */
export async function revokeGoogleToken(token: string): Promise<void> {
  try {
    await providerJson({ service: TOKEN_SERVICE, url: REVOKE_URL, schema: z.unknown(), classify: tokenFailure, init: formPost({ token }) });
  } catch (error) {
    if (error instanceof ProviderError && error.status === 400) return;
    throw error;
  }
}

export async function gmailProfile(accessToken: string): Promise<GmailProfile> {
  return providerJson({ service: GMAIL_SERVICE, url: `${GMAIL_URL}/profile`, schema: gmailProfileSchema, init: bearer(accessToken) });
}

/** One page of message ids, newest first, across the mailbox except spam and trash. */
export async function gmailMessagePage(accessToken: string, opts: { pageToken?: string; maxResults: number }): Promise<GmailMessageList> {
  const params = new URLSearchParams({ maxResults: String(opts.maxResults) });
  if (opts.pageToken) params.set("pageToken", opts.pageToken);
  return providerJson({ service: GMAIL_SERVICE, url: `${GMAIL_URL}/messages?${params.toString()}`, schema: gmailMessageListSchema, init: bearer(accessToken) });
}

/** One page of messages added since a history id. A 404 means the history id is too old. */
export async function gmailHistoryPage(
  accessToken: string,
  opts: { startHistoryId: string; pageToken?: string; maxResults: number },
): Promise<GmailHistoryList> {
  const params = new URLSearchParams({ startHistoryId: opts.startHistoryId, historyTypes: "messageAdded", maxResults: String(opts.maxResults) });
  if (opts.pageToken) params.set("pageToken", opts.pageToken);
  return providerJson({ service: GMAIL_SERVICE, url: `${GMAIL_URL}/history?${params.toString()}`, schema: gmailHistoryListSchema, init: bearer(accessToken) });
}

/** A message's labels, date and address and subject headers; null if it was deleted since it was listed. */
export async function gmailMessage(accessToken: string, id: string): Promise<GmailMessage | null> {
  const params = new URLSearchParams({ format: "metadata" });
  for (const header of GMAIL_METADATA_HEADERS) params.append("metadataHeaders", header);
  try {
    return await providerJson({
      service: GMAIL_SERVICE,
      url: `${GMAIL_URL}/messages/${encodeURIComponent(id)}?${params.toString()}`,
      schema: gmailMessageSchema,
      init: bearer(accessToken),
    });
  } catch (error) {
    if (error instanceof ProviderError && error.failure === "not_found") return null;
    throw error;
  }
}
