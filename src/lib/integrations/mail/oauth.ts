import "server-only";
import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { workspaces } from "@/db/schema";
import { decrypt, encrypt, hmacSha256Hex, randomToken, safeEqual } from "@/lib/crypto";
import { env } from "@/lib/env";
import { absoluteUrl, clientIp } from "@/lib/http";
import { AuthorizationError, authorizeWorkspace, getCurrentUser, type WorkspaceContext } from "@/lib/session";
import { MAIL_CLIENTS } from "./clients";
import { findMailbox, saveMailbox } from "./connections";
import { ProviderError } from "./errors";
import type { ConnectError } from "./notices";
import { OAUTH_STATE_TTL_SECONDS, pkceChallenge, readOAuthState, signOAuthState } from "./oauth-state";
import { MAILBOX_LABEL, type MailProvider } from "./providers";
import { grantedScopes, missingScopes } from "./tokens";

/**
 * RoundPath's own OAuth flow for connecting a Gmail or Outlook mailbox (separate from social
 * sign-in, which asks for identity only). Start: a same-site POST from the connections page
 * sets a short-lived httpOnly cookie with a nonce and the PKCE verifier, then sends the person
 * to the provider with a signed state naming the provider, workspace and user. Callback: the
 * state, cookie, signed-in user and workspace access must all agree before the code is
 * exchanged and the tokens are stored encrypted.
 */

const pendingSchema = z.object({ nonce: z.string().min(22), verifier: z.string().min(43).max(128) });
/** A workspace slug as `slugify` makes them, so it is safe to put in a redirect path. */
const startSchema = z.object({ workspace: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(100) });

const cookieName = (provider: MailProvider) => `rp_mail_oauth_${provider}`;
const callbackPath = (provider: MailProvider) => `/api/integrations/${provider}/callback`;
const connectionsPath = (slug: string) => `/w/${slug}/settings/connections`;

/** The state key, kept apart from other uses of the app key. */
function stateSecret(): string {
  return hmacSha256Hex(env.APP_ENCRYPTION_KEY, "mail-oauth-state");
}

function cookieOptions(provider: MailProvider) {
  return {
    httpOnly: true,
    secure: new URL(env.APP_URL).protocol === "https:",
    // Lax: the provider's redirect back is a top-level GET, which still carries the cookie.
    sameSite: "lax" as const,
    path: callbackPath(provider),
  };
}

function redirect(path: string, provider: MailProvider): NextResponse {
  const response = NextResponse.redirect(absoluteUrl(path, env.APP_URL), { status: 303, headers: { "Cache-Control": "no-store" } });
  response.cookies.set(cookieName(provider), "", { ...cookieOptions(provider), maxAge: 0 });
  return response;
}

function backToConnections(slug: string, provider: MailProvider, query: { error: ConnectError } | { connected: MailProvider }): NextResponse {
  const params = new URLSearchParams("error" in query ? { error: query.error, provider } : { connected: query.connected });
  return redirect(`${connectionsPath(slug)}?${params.toString()}`, provider);
}

function refuse(status: number, error: string): NextResponse {
  return NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

/** A state that isn't ours: nothing in it, not even the workspace, can be used to redirect. */
function invalidLink(provider: MailProvider): NextResponse {
  const response = new NextResponse("This connection link isn’t valid. Go back to RoundPath and connect your mailbox again.", {
    status: 400,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
  response.cookies.set(cookieName(provider), "", { ...cookieOptions(provider), maxAge: 0 });
  return response;
}

function notConfigured(provider: MailProvider): NextResponse {
  return refuse(404, `${MAILBOX_LABEL[provider]} sync isn’t set up on this server.`);
}

/** Browsers say where a POST came from; a request from another site is refused. */
function fromThisSite(request: NextRequest): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  const origin = request.headers.get("origin");
  return origin === null || origin === new URL(env.APP_URL).origin;
}

async function readStartForm(request: NextRequest): Promise<z.infer<typeof startSchema> | null> {
  if (!request.headers.get("content-type")?.includes("application/x-www-form-urlencoded")) return null;
  const form = await request.formData();
  const parsed = startSchema.safeParse({ workspace: form.get("workspace") });
  return parsed.success ? parsed.data : null;
}

/** Who may connect a mailbox here: a member of a founder workspace with Raise CRM. */
async function authorizeMailbox(slug: string): Promise<WorkspaceContext | null> {
  try {
    const ctx = await authorizeWorkspace(slug, { feature: "raise_crm" });
    return ctx.workspace.kind === "founder" ? ctx : null;
  } catch (error) {
    if (error instanceof AuthorizationError) return null;
    throw error;
  }
}

/** POST /api/integrations/{provider}/start, from the Connect button. */
export async function startMailConnection(provider: MailProvider, request: NextRequest): Promise<NextResponse> {
  const client = MAIL_CLIENTS[provider];
  if (!client.configured()) return notConfigured(provider);
  if (!fromThisSite(request)) return refuse(403, "Connect your mailbox from RoundPath’s settings.");
  const form = await readStartForm(request);
  if (!form) return refuse(400, "Choose a workspace to connect the mailbox to.");
  const slug = form.workspace;

  const user = await getCurrentUser();
  if (!user) return redirect(`/sign-in?next=${encodeURIComponent(connectionsPath(slug))}`, provider);
  const ctx = await authorizeMailbox(slug);
  if (!ctx) return backToConnections(slug, provider, { error: "not_allowed" });
  const current = await findMailbox(ctx.workspace.id, user.id);
  if (current && current.provider !== provider) return backToConnections(slug, provider, { error: "one_mailbox" });

  const nonce = randomToken(32);
  const verifier = randomToken(48);
  const state = signOAuthState(
    {
      v: 1,
      provider,
      workspaceId: ctx.workspace.id,
      userId: user.id,
      nonce,
      exp: Math.floor(Date.now() / 1000) + OAUTH_STATE_TTL_SECONDS,
    },
    stateSecret(),
  );
  const url = client.authorizationUrl({
    state,
    codeChallenge: pkceChallenge(verifier),
    redirectUri: absoluteUrl(callbackPath(provider), env.APP_URL),
    loginHint: current?.address ?? user.email,
  });
  const response = NextResponse.redirect(url, { status: 303, headers: { "Cache-Control": "no-store" } });
  response.cookies.set(cookieName(provider), encrypt(JSON.stringify({ nonce, verifier })), {
    ...cookieOptions(provider),
    maxAge: OAUTH_STATE_TTL_SECONDS,
  });
  return response;
}

function openPending(value: string | undefined): z.infer<typeof pendingSchema> | null {
  if (!value) return null;
  let json: string;
  try {
    json = decrypt(value);
  } catch (error) {
    // Altered, or sealed with a key that has since changed: the same as no cookie.
    if (error instanceof Error) return null;
    throw error;
  }
  // Authenticated by AES-GCM, so this is the JSON written at start.
  const parsed = pendingSchema.safeParse(JSON.parse(json));
  return parsed.success ? parsed.data : null;
}

async function workspaceSlug(workspaceId: string): Promise<string | null> {
  const [row] = await getDb().select({ slug: workspaces.slug }).from(workspaces).where(eq(workspaces.id, workspaceId)).limit(1);
  return row?.slug ?? null;
}

/** Revokes a grant the person just made but RoundPath won't keep. */
async function discardGrant(provider: MailProvider, token: string): Promise<void> {
  const revoke = MAIL_CLIENTS[provider].revoke;
  if (!revoke) return;
  try {
    await revoke(token);
  } catch (error) {
    if (!(error instanceof ProviderError)) throw error;
    console.error(`Could not revoke an unused ${provider} grant: ${error.message}`);
  }
}

/** GET /api/integrations/{provider}/callback, where the provider sends the person back. */
export async function finishMailConnection(provider: MailProvider, request: NextRequest): Promise<NextResponse> {
  const query = request.nextUrl.searchParams;
  const check = readOAuthState(query.get("state") ?? "", stateSecret(), Math.floor(Date.now() / 1000));
  if (check.status === "invalid" || check.state.provider !== provider) return invalidLink(provider);
  const { state } = check;
  const slug = await workspaceSlug(state.workspaceId);
  if (!slug) return invalidLink(provider);
  if (check.status === "expired") return backToConnections(slug, provider, { error: "expired" });
  const pending = openPending(request.cookies.get(cookieName(provider))?.value);
  if (!pending || !safeEqual(pending.nonce, state.nonce)) return backToConnections(slug, provider, { error: "expired" });

  const user = await getCurrentUser();
  if (!user) return redirect(`/sign-in?next=${encodeURIComponent(connectionsPath(slug))}`, provider);
  if (user.id !== state.userId) return backToConnections(slug, provider, { error: "wrong_user" });
  const client = MAIL_CLIENTS[provider];
  if (!client.configured()) return notConfigured(provider);
  const ctx = await authorizeMailbox(slug);
  if (!ctx || ctx.workspace.id !== state.workspaceId) return backToConnections(slug, provider, { error: "not_allowed" });

  const providerError = query.get("error");
  if (providerError) return backToConnections(slug, provider, { error: providerError === "access_denied" ? "denied" : "failed" });
  const code = query.get("code");
  if (!code) return backToConnections(slug, provider, { error: "failed" });

  try {
    const tokens = await client.exchangeCode({ code, codeVerifier: pending.verifier, redirectUri: absoluteUrl(callbackPath(provider), env.APP_URL) });
    const scopes = grantedScopes(tokens.scope);
    const refreshToken = tokens.refresh_token;
    if (missingScopes(scopes, client.requiredScopes).length > 0 || !refreshToken) {
      await discardGrant(provider, refreshToken ?? tokens.access_token);
      return backToConnections(slug, provider, { error: refreshToken ? "scope" : "failed" });
    }
    const mailbox = await client.mailbox(tokens.access_token);
    if (!mailbox.address) {
      await discardGrant(provider, refreshToken);
      return backToConnections(slug, provider, { error: "failed" });
    }
    const saved = await saveMailbox({
      workspaceId: ctx.workspace.id,
      userId: user.id,
      provider,
      address: mailbox.address,
      label: mailbox.label,
      tokens: { ...tokens, refresh_token: refreshToken },
      scopes,
      audit: { actorType: "user", actorId: user.id, ip: clientIp(request.headers), userAgent: request.headers.get("user-agent") },
    });
    if (!saved.ok) {
      await discardGrant(provider, refreshToken);
      return backToConnections(slug, provider, { error: saved.reason });
    }
    return backToConnections(slug, provider, { connected: provider });
  } catch (error) {
    if (!(error instanceof ProviderError)) throw error;
    console.error(`Connecting a ${provider} mailbox failed: ${error.message}`);
    return backToConnections(slug, provider, { error: "failed" });
  }
}
