import { NextResponse } from "next/server";
import { z } from "zod";
import { encrypt, randomToken } from "@/lib/crypto";
import { env } from "@/lib/env";
import { hubspotCredentials, hubspotRedirectUri } from "@/lib/integrations/hubspot/api";
import { HUBSPOT_ROUTES_PATH, authorizeUrl } from "@/lib/integrations/hubspot/config";
import { authorizeHubspotSettings } from "@/lib/integrations/hubspot/connection";
import {
  OAUTH_STATE_COOKIE,
  OAUTH_STATE_TTL_SECONDS,
  hubspotSettingsPath,
  type ConnectOutcome,
  type OAuthState,
} from "@/lib/integrations/hubspot/oauth-state";
import { AuthorizationError, getCurrentUser } from "@/lib/session";

const formSchema = z.object({ workspace: z.string().trim().min(1).max(120) });

/** The posted form, or null when the body isn't one (then the request is rejected as malformed). */
async function readForm(request: Request): Promise<FormData | null> {
  try {
    return await request.formData();
  } catch {
    return null;
  }
}

const back = (slug: string, outcome: ConnectOutcome) =>
  NextResponse.redirect(new URL(hubspotSettingsPath(slug, outcome), env.APP_URL), 303);

/**
 * Starts connecting HubSpot from the settings page's form (POST, same origin only). Owners of
 * Investor Fund workspaces only. Sends the browser to HubSpot's install page with a random
 * state, and keeps that state, the user and the workspace in an encrypted httpOnly cookie
 * that the callback checks within ten minutes.
 */
export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(env.APP_URL).origin) {
    return NextResponse.json({ error: "Start the HubSpot connection from RoundPath’s settings page." }, { status: 403 });
  }
  const body = await readForm(request);
  const form = formSchema.safeParse(body ? Object.fromEntries(body) : {});
  if (!form.success) return NextResponse.json({ error: "Choose a workspace to connect HubSpot to." }, { status: 400 });
  const slug = form.data.workspace;

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.redirect(new URL(`/sign-in?next=${encodeURIComponent(hubspotSettingsPath(slug))}`, env.APP_URL), 303);
  }
  let workspaceId: string;
  try {
    workspaceId = (await authorizeHubspotSettings(slug)).ctx.workspace.id;
  } catch (error) {
    if (error instanceof AuthorizationError) return back(slug, "not_allowed");
    throw error;
  }
  const credentials = hubspotCredentials();
  if (!credentials) return back(slug, "unavailable");

  const state: OAuthState = { nonce: randomToken(32), userId: user.id, workspaceId, slug, issuedAt: Date.now() };
  const response = NextResponse.redirect(
    authorizeUrl({ clientId: credentials.clientId, redirectUri: hubspotRedirectUri(), state: state.nonce }),
    303,
  );
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set(OAUTH_STATE_COOKIE, encrypt(JSON.stringify(state)), {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: HUBSPOT_ROUTES_PATH,
    maxAge: OAUTH_STATE_TTL_SECONDS,
  });
  return response;
}
