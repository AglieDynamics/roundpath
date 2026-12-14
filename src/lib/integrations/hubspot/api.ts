import "server-only";
import type { z } from "zod";
import { env } from "@/lib/env";
import { absoluteUrl } from "@/lib/http";
import { HUBSPOT_API_BASE, HUBSPOT_CALLBACK_PATH, hubspotPaths } from "./config";
import { HubspotError, MAX_INLINE_WAIT_MS, failureForStatus, rateLimitWaitMs, tokenFailureForStatus, type HubspotFailure } from "./errors";
import { accountDetailsSchema, readErrorBody, tokenResponseSchema, type AccountDetails, type TokenResponse } from "./schemas";

/**
 * HTTP to HubSpot. Every response is validated with Zod. A 429 is retried in place when
 * HubSpot's wait is short (Retry-After, else the rate-limit window); a longer wait, a 5xx or a
 * network failure is thrown for the job queue to retry. Tokens and request bodies never appear
 * in errors or logs.
 */

const TIMEOUT_MS = 20_000;
const MAX_ATTEMPTS = 3;

export type HubspotRequest = { method: "GET" | "POST" | "PATCH" | "PUT"; path: string; body?: unknown };

/** The app's credentials, or null while HUBSPOT_CLIENT_ID and HUBSPOT_CLIENT_SECRET aren't set. */
export function hubspotCredentials(): { clientId: string; clientSecret: string } | null {
  const clientId = env.HUBSPOT_CLIENT_ID;
  const clientSecret = env.HUBSPOT_CLIENT_SECRET;
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export function isHubspotConfigured(): boolean {
  return hubspotCredentials() !== null;
}

/** Must match the redirect URL registered in the HubSpot app exactly. */
export function hubspotRedirectUri(): string {
  return absoluteUrl(HUBSPOT_CALLBACK_PATH, env.APP_URL);
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function send(request: HubspotRequest, init: RequestInit): Promise<Response> {
  try {
    return await fetch(`${HUBSPOT_API_BASE}${request.path}`, { ...init, method: request.method, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    throw new HubspotError("network", `${request.method} ${request.path} failed before a response`, { cause: error });
  }
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    // Not JSON (an HTML error page from a proxy, say): callers treat null as an unreadable body.
    return null;
  }
}

type FailureFor = (status: number) => HubspotFailure;

function errorFromBody(status: number, body: unknown, request: HubspotRequest, failureFor: FailureFor): HubspotError {
  const fields = readErrorBody(body);
  const code = fields.category ?? fields.error ?? fields.status;
  const message = fields.message ? `: ${fields.message.slice(0, 300)}` : "";
  return new HubspotError(failureFor(status), `${request.method} ${request.path} answered ${status}${code ? ` ${code}` : ""}${message}`, { status });
}

async function errorFrom(response: Response, request: HubspotRequest, failureFor: FailureFor): Promise<HubspotError> {
  return errorFromBody(response.status, await readJson(response), request, failureFor);
}

/** Sends the request, waiting out short rate limits, and returns the response that came back. */
async function sendWithRateLimit(request: HubspotRequest, init: RequestInit, failureFor: FailureFor): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const response = await send(request, init);
    if (response.status !== 429) return response;
    const body = await readJson(response);
    const wait = rateLimitWaitMs({
      retryAfter: response.headers.get("retry-after"),
      intervalMs: response.headers.get("x-hubspot-ratelimit-interval-milliseconds"),
      policyName: readErrorBody(body).policyName,
      now: Date.now(),
    });
    if (wait === null || wait > MAX_INLINE_WAIT_MS || attempt >= MAX_ATTEMPTS) throw errorFromBody(response.status, body, request, failureFor);
    await sleep(wait);
  }
}

async function parsed<T>(response: Response, request: HubspotRequest, schema: z.ZodType<T>): Promise<T> {
  const result = schema.safeParse(await readJson(response));
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join(".") || "(root)").slice(0, 5).join(", ");
    throw new HubspotError("unexpected_response", `${request.method} ${request.path} returned an unexpected body (${fields})`, {
      status: response.status,
    });
  }
  return result.data;
}

/** A CRM, pipeline or account call with the connection's access token. */
export async function hubspotApi<T>(accessToken: string, request: HubspotRequest, schema: z.ZodType<T>): Promise<T> {
  const headers: Record<string, string> = { Authorization: `Bearer ${accessToken}`, Accept: "application/json" };
  if (request.body !== undefined) headers["Content-Type"] = "application/json";
  const init: RequestInit = { headers, body: request.body === undefined ? undefined : JSON.stringify(request.body) };
  const response = await sendWithRateLimit(request, init, failureForStatus);
  if (!response.ok) throw await errorFrom(response, request, failureForStatus);
  return parsed(response, request, schema);
}

/** A form POST to one of the OAuth endpoints, signed with the app's credentials. */
async function oauthPost(path: string, fields: Record<string, string>): Promise<{ request: HubspotRequest; response: Response }> {
  const credentials = hubspotCredentials();
  if (!credentials) throw new HubspotError("unauthorized", "HUBSPOT_CLIENT_ID and HUBSPOT_CLIENT_SECRET are not set");
  const request: HubspotRequest = { method: "POST", path };
  const body = new URLSearchParams({ ...fields, client_id: credentials.clientId, client_secret: credentials.clientSecret });
  const init: RequestInit = { headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body };
  const response = await sendWithRateLimit(request, init, tokenFailureForStatus);
  if (!response.ok) throw await errorFrom(response, request, tokenFailureForStatus);
  return { request, response };
}

async function tokenRequest(grant: Record<string, string>): Promise<TokenResponse> {
  const { request, response } = await oauthPost(hubspotPaths.token, grant);
  return parsed(response, request, tokenResponseSchema);
}

/** Trades the code from the OAuth callback for the first access and refresh tokens. */
export function exchangeAuthorizationCode(code: string): Promise<TokenResponse> {
  return tokenRequest({ grant_type: "authorization_code", code, redirect_uri: hubspotRedirectUri() });
}

/** A new access token. HubSpot answers 400 when the refresh token was revoked or the app removed. */
export function refreshAccessToken(refreshToken: string): Promise<TokenResponse> {
  return tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken });
}

/** Revokes a refresh token: the app loses access to the account until someone connects again. */
export async function revokeRefreshToken(refreshToken: string): Promise<void> {
  const { response } = await oauthPost(hubspotPaths.revokeToken, { token: refreshToken, token_type_hint: "refresh_token" });
  // HubSpot answers 200 with no body; reading it releases the connection.
  await response.text();
}

/** The connected account: portal id, UI host and the currencies deals may use. */
export function fetchAccountDetails(accessToken: string): Promise<AccountDetails> {
  return hubspotApi(accessToken, { method: "GET", path: hubspotPaths.accountDetails }, accountDetailsSchema);
}
