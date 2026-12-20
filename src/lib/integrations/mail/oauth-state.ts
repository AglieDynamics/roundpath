/**
 * The OAuth `state` for connecting a mailbox, and PKCE. The state names the provider,
 * workspace and user and carries a nonce that must equal the one in the httpOnly cookie set
 * when the flow started; it is HMAC-signed and expires after ten minutes. Pure: node:crypto only.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { MAIL_PROVIDERS } from "./providers";

export const OAUTH_STATE_TTL_SECONDS = 600;

const stateSchema = z.object({
  v: z.literal(1),
  provider: z.enum(MAIL_PROVIDERS),
  workspaceId: z.uuid(),
  userId: z.string().min(1).max(200),
  nonce: z.string().regex(/^[\w-]{22,128}$/),
  /** Unix seconds. */
  exp: z.number().int().positive(),
});
export type OAuthState = z.infer<typeof stateSchema>;

export type OAuthStateCheck =
  | { status: "valid"; state: OAuthState }
  /** Correctly signed but too old: safe to send the person back to start again. */
  | { status: "expired"; state: OAuthState }
  /** Malformed or not signed by us: nothing in it can be trusted. */
  | { status: "invalid" };

const INVALID: OAuthStateCheck = { status: "invalid" };

function mac(secret: string, body: string): Buffer {
  return createHmac("sha256", secret).update(`mail-oauth-state.${body}`).digest();
}

export function signOAuthState(state: OAuthState, secret: string): string {
  const body = Buffer.from(JSON.stringify(stateSchema.parse(state))).toString("base64url");
  return `${body}.${mac(secret, body).toString("base64url")}`;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

export function readOAuthState(value: string, secret: string, nowSeconds: number): OAuthStateCheck {
  const parts = value.split(".");
  const [body, signature] = parts;
  if (parts.length !== 2 || !body || !signature) return INVALID;
  const given = Buffer.from(signature, "base64url");
  const expected = mac(secret, body);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return INVALID;
  const parsed = stateSchema.safeParse(parseJson(Buffer.from(body, "base64url").toString("utf8")));
  if (!parsed.success) return INVALID;
  return { status: parsed.data.exp <= nowSeconds ? "expired" : "valid", state: parsed.data };
}

/** PKCE S256 challenge for a code verifier (RFC 7636). */
export function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}
