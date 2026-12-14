/**
 * "Continue with Google / Microsoft": the providers, and the messages for the `?error=` codes
 * a social sign-in can come back with. Better Auth sends OAuth failures to the sign-in or
 * sign-up page with a code; the two refusals RoundPath adds itself are raised in
 * `lib/auth.ts`. Safe for client and server.
 */

export const SOCIAL_PROVIDERS = ["google", "microsoft"] as const;
export type SocialProvider = (typeof SOCIAL_PROVIDERS)[number];

export const SOCIAL_PROVIDER_LABEL: Record<SocialProvider, string> = { google: "Google", microsoft: "Microsoft" };

/** Error codes RoundPath's auth hooks raise during a social sign-in. */
export const SOCIAL_SIGN_IN_ERROR = {
  /** The account has two-factor on, which only password sign-in checks. */
  twoFactor: "two_factor_requires_password",
  /** The provider didn't vouch for the email address, so it can't open or create an account. */
  unverifiedEmail: "provider_email_not_verified",
} as const;

const MESSAGES: Record<string, string> = {
  [SOCIAL_SIGN_IN_ERROR.twoFactor]:
    "Your account uses two-factor authentication. Sign in with your email and password, then enter the code from your authenticator app.",
  [SOCIAL_SIGN_IN_ERROR.unverifiedEmail]:
    "That account’s provider hasn’t confirmed its email address, so we can’t use it to sign in. Use your email and password instead.",
  account_not_linked:
    "An account with this email already exists. Sign in with your email and password; if you haven’t confirmed your email yet, we’ll send a new link.",
  access_denied: "Sign-in was cancelled. Try again when you’re ready.",
  email_not_found: "That account didn’t share an email address with us. Use another account, or your email and password.",
};

const FALLBACK = "We couldn’t finish signing you in with that account. Try again, or use your email and password.";

/** The message for a social sign-in error code, or null when there is none. */
export function socialSignInError(code: string | null | undefined): string | null {
  if (!code) return null;
  return MESSAGES[code] ?? FALLBACK;
}
