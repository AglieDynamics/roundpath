import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { decrypt, safeEqual } from "@/lib/crypto";
import { env } from "@/lib/env";
import { exchangeAuthorizationCode, fetchAccountDetails } from "@/lib/integrations/hubspot/api";
import { HUBSPOT_ROUTES_PATH } from "@/lib/integrations/hubspot/config";
import { authorizeHubspotSettings, saveHubspotConnection } from "@/lib/integrations/hubspot/connection";
import { HubspotError } from "@/lib/integrations/hubspot/errors";
import {
  OAUTH_STATE_COOKIE,
  hubspotSettingsPath,
  parseOAuthState,
  stateProblem,
  type ConnectOutcome,
  type OAuthState,
} from "@/lib/integrations/hubspot/oauth-state";
import { AuthorizationError, getCurrentUser } from "@/lib/session";

const querySchema = z.object({
  code: z.string().min(1).max(2048).optional(),
  state: z.string().min(1).max(512).optional(),
  error: z.string().max(200).optional(),
});

/** The state cookie's payload, or null when it is missing, tampered with or not RoundPath's. */
function readStateCookie(request: NextRequest): OAuthState | null {
  const sealed = request.cookies.get(OAUTH_STATE_COOKIE)?.value;
  if (!sealed) return null;
  let json: string;
  try {
    json = decrypt(sealed);
  } catch {
    // AES-GCM refuses anything RoundPath didn't encrypt with its key: treat it as no state.
    return null;
  }
  return parseOAuthState(json);
}

/** Every answer clears the state cookie, so a state is used at most once. */
function finish(response: NextResponse): NextResponse {
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set(OAUTH_STATE_COOKIE, "", { httpOnly: true, secure: env.NODE_ENV === "production", sameSite: "lax", path: HUBSPOT_ROUTES_PATH, maxAge: 0 });
  return response;
}

const redirectTo = (path: string) => finish(NextResponse.redirect(new URL(path, env.APP_URL), 303));
const back = (slug: string, outcome: ConnectOutcome) => redirectTo(hubspotSettingsPath(slug, outcome));

/**
 * HubSpot sends the person back here after the install page. The state must match the
 * encrypted cookie set by the start route (constant-time comparison), belong to the signed-in
 * user and be under ten minutes old. Then the code is exchanged for tokens, the account is
 * read, and the connection is saved for the workspace the flow started from.
 */
export async function GET(request: NextRequest) {
  const query = querySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  const state = readStateCookie(request);
  if (!query.success || !state || !query.data.state || !safeEqual(query.data.state, state.nonce)) {
    return finish(
      new NextResponse("This HubSpot connection link isn’t valid. Start again from Settings, HubSpot in RoundPath.", {
        status: 400,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      }),
    );
  }

  const user = await getCurrentUser();
  if (!user) return redirectTo(`/sign-in?next=${encodeURIComponent(hubspotSettingsPath(state.slug))}`);
  const problem = stateProblem(state, { userId: user.id, now: Date.now() });
  if (problem) return back(state.slug, problem);
  if (query.data.error) return back(state.slug, "denied");
  if (!query.data.code) return back(state.slug, "failed");

  try {
    const { ctx, actor } = await authorizeHubspotSettings(state.slug);
    if (ctx.workspace.id !== state.workspaceId) return back(state.slug, "not_allowed");
    const tokens = await exchangeAuthorizationCode(query.data.code);
    const account = await fetchAccountDetails(tokens.access_token);
    if (tokens.hub_id !== undefined && tokens.hub_id !== account.portalId) {
      throw new HubspotError("unexpected_response", `token hub ${tokens.hub_id} differs from account ${account.portalId}`);
    }
    await saveHubspotConnection({ workspaceId: ctx.workspace.id, userId: user.id, tokens, account, actor });
    return back(state.slug, "connected");
  } catch (error) {
    if (error instanceof AuthorizationError) return back(state.slug, "not_allowed");
    if (error instanceof HubspotError) {
      console.error("HubSpot connection failed", error.message);
      return back(state.slug, "failed");
    }
    throw error;
  }
}
