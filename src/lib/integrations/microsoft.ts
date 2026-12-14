import "server-only";
import { env } from "@/lib/env";
import { tokenFailure } from "@/lib/integrations/mail/errors";
import { GRAPH_BASE_URL, graphDeltaPageSchema, graphMeSchema, type GraphDeltaPage, type GraphMe } from "@/lib/integrations/mail/graph";
import { bearer, formPost, providerJson } from "@/lib/integrations/mail/provider-http";
import { tokenResponseSchema, type TokenResponse } from "@/lib/integrations/mail/tokens";

/**
 * Microsoft: the Entra app behind "Sign in with Microsoft" (Better Auth, identity scopes) and
 * Outlook outreach sync (RoundPath's own flow, Mail.ReadBasic), plus the Graph calls the sync
 * makes. The tenant defaults to "common": work, school and personal accounts.
 */

export type MicrosoftCredentials = { clientId: string; clientSecret: string; tenantId: string };

/** The Microsoft app, or null until both its id and secret are configured. */
export function microsoftCredentials(): MicrosoftCredentials | null {
  const clientId = env.MICROSOFT_CLIENT_ID;
  const clientSecret = env.MICROSOFT_CLIENT_SECRET;
  return clientId && clientSecret ? { clientId, clientSecret, tenantId: env.MICROSOFT_TENANT_ID } : null;
}

function requireCredentials(): MicrosoftCredentials {
  const credentials = microsoftCredentials();
  if (!credentials) throw new Error("Microsoft OAuth is not configured (MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET)");
  return credentials;
}

/** Message headers without bodies, a refresh token, and the mailbox address. */
export const OUTLOOK_SCOPES = ["Mail.ReadBasic", "offline_access", "User.Read"] as const;
/** What the token response must list as granted (offline_access shows as a refresh token instead). */
export const OUTLOOK_REQUIRED_SCOPES = ["Mail.ReadBasic", "User.Read"] as const;

const TOKEN_SERVICE = "Microsoft sign-in";
const GRAPH_SERVICE = "Outlook";
/** Graph pages of 50, with ids that survive moving a message between folders. */
const GRAPH_PREFER = 'odata.maxpagesize=50, IdType="ImmutableId"';

const identityUrl = (tenantId: string, endpoint: "authorize" | "token") =>
  `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/${endpoint}`;

type AuthorizationInput = { state: string; codeChallenge: string; redirectUri: string; loginHint: string };

export function outlookAuthorizationUrl({ state, codeChallenge, redirectUri, loginHint }: AuthorizationInput): string {
  const { clientId, tenantId } = requireCredentials();
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    response_mode: "query",
    redirect_uri: redirectUri,
    scope: OUTLOOK_SCOPES.join(" "),
    prompt: "select_account",
    login_hint: loginHint,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });
  return `${identityUrl(tenantId, "authorize")}?${params.toString()}`;
}

export async function exchangeMicrosoftCode(input: { code: string; codeVerifier: string; redirectUri: string }): Promise<TokenResponse> {
  const { clientId, clientSecret, tenantId } = requireCredentials();
  return providerJson({
    service: TOKEN_SERVICE,
    url: identityUrl(tenantId, "token"),
    schema: tokenResponseSchema,
    classify: tokenFailure,
    init: formPost({
      grant_type: "authorization_code",
      code: input.code,
      code_verifier: input.codeVerifier,
      redirect_uri: input.redirectUri,
      scope: OUTLOOK_SCOPES.join(" "),
      client_id: clientId,
      client_secret: clientSecret,
    }),
  });
}

/** Microsoft rotates refresh tokens: store the one that comes back. */
export async function refreshMicrosoftToken(refreshToken: string): Promise<TokenResponse> {
  const { clientId, clientSecret, tenantId } = requireCredentials();
  return providerJson({
    service: TOKEN_SERVICE,
    url: identityUrl(tenantId, "token"),
    schema: tokenResponseSchema,
    classify: tokenFailure,
    init: formPost({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      scope: OUTLOOK_SCOPES.join(" "),
      client_id: clientId,
      client_secret: clientSecret,
    }),
  });
}

export async function graphMe(accessToken: string): Promise<GraphMe> {
  return providerJson({
    service: GRAPH_SERVICE,
    url: `${GRAPH_BASE_URL}/me?$select=mail,userPrincipalName,displayName`,
    schema: graphMeSchema,
    init: bearer(accessToken),
  });
}

/** One page of a folder's message delta; `url` is an initial delta URL or a next or delta link. A 410 means start over. */
export async function graphDeltaPage(accessToken: string, url: string): Promise<GraphDeltaPage> {
  return providerJson({ service: GRAPH_SERVICE, url, schema: graphDeltaPageSchema, init: bearer(accessToken, { Prefer: GRAPH_PREFER }) });
}
