/**
 * The OAuth round trip to HubSpot. The start route puts a random nonce in the `state`
 * parameter and an encrypted, httpOnly cookie holding that nonce, the user and the workspace;
 * the callback accepts HubSpot's answer only when both match within ten minutes. The outcome,
 * like a disconnect's, goes back to the settings page as `?hubspot=<outcome>`. Pure, so the
 * rules are unit-tested.
 */
import { z } from "zod";

export const OAUTH_STATE_COOKIE = "rp_hubspot_oauth";
export const OAUTH_STATE_TTL_SECONDS = 600;
/** Clock skew tolerated for a cookie that claims to be from the future. */
const FUTURE_SKEW_MS = 60_000;

export const oauthStateSchema = z.object({
  nonce: z.string().min(32),
  userId: z.string().min(1),
  workspaceId: z.uuid(),
  slug: z.string().min(1),
  issuedAt: z.number().int().positive(),
});
export type OAuthState = z.infer<typeof oauthStateSchema>;

/** The cookie's payload, or null when it isn't one RoundPath wrote. */
export function parseOAuthState(json: string): OAuthState | null {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    // Not JSON, so not a cookie RoundPath wrote; the caller rejects the callback.
    return null;
  }
  const parsed = oauthStateSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Why a well-formed state can't be accepted now, or null when it can. */
export function stateProblem(state: OAuthState, check: { userId: string; now: number }): "expired" | "wrong_user" | null {
  const age = check.now - state.issuedAt;
  if (age > OAUTH_STATE_TTL_SECONDS * 1000 || age < -FUTURE_SKEW_MS) return "expired";
  if (state.userId !== check.userId) return "wrong_user";
  return null;
}

/** What the settings page reports after the OAuth round trip, or after a disconnect. */
export const CONNECT_OUTCOMES = [
  "connected",
  "denied",
  "expired",
  "wrong_user",
  "failed",
  "not_allowed",
  "unavailable",
  "disconnected",
  "disconnect_unconfirmed",
] as const;
export type ConnectOutcome = (typeof CONNECT_OUTCOMES)[number];

export const CONNECT_OUTCOME_MESSAGE: Record<ConnectOutcome, { tone: "ok" | "warn" | "error"; text: string }> = {
  connected: { tone: "ok", text: "HubSpot is connected. Choose a pipeline and match your stages to start syncing." },
  denied: { tone: "warn", text: "HubSpot wasn’t connected because access wasn’t approved in HubSpot." },
  expired: { tone: "error", text: "The connection took longer than 10 minutes or was started in another browser. Connect again." },
  wrong_user: { tone: "error", text: "The connection was started by a different RoundPath account. Connect again while signed in as yourself." },
  failed: { tone: "error", text: "HubSpot didn’t complete the connection. Try again in a moment." },
  not_allowed: { tone: "error", text: "Only owners of an Investor Fund workspace can connect HubSpot." },
  unavailable: { tone: "error", text: "HubSpot isn’t set up for RoundPath on this server yet." },
  disconnected: { tone: "ok", text: "HubSpot is disconnected and RoundPath’s access is revoked. Records already in HubSpot stay there." },
  disconnect_unconfirmed: {
    tone: "warn",
    text: "HubSpot is disconnected and RoundPath deleted its access, but HubSpot didn’t confirm the revoke. To be sure, uninstall RoundPath from Connected apps in HubSpot.",
  },
};

export function parseConnectOutcome(value: string | string[] | undefined): ConnectOutcome | null {
  return typeof value === "string" && (CONNECT_OUTCOMES as readonly string[]).includes(value) ? (value as ConnectOutcome) : null;
}

export function hubspotSettingsPath(slug: string, outcome?: ConnectOutcome): string {
  const path = `/w/${encodeURIComponent(slug)}/settings/hubspot`;
  return outcome ? `${path}?hubspot=${outcome}` : path;
}
