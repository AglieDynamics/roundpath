type AuthError = { code?: string; message?: string } | null | undefined;

const MESSAGES: Record<string, string> = {
  INVALID_PASSWORD: "That password isn’t right. Try again.",
  PASSWORD_TOO_SHORT: "Use at least 10 characters for your new password.",
  PASSWORD_TOO_LONG: "Use 128 characters or fewer.",
  CREDENTIAL_ACCOUNT_NOT_FOUND: "This account signs in without a password, so there’s none to change.",
  SESSION_EXPIRED: "For your security, sign in again before changing this.",
  INVALID_CODE: "That code isn’t right. Codes change every 30 seconds; enter the one your app shows now.",
  TOTP_ALREADY_ENABLED: "Two-factor sign-in is already on.",
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: "Too many wrong codes. Wait a minute, then try a new one.",
  ACCOUNT_TEMPORARILY_LOCKED: "Too many wrong codes. Wait a few minutes, then try again.",
};

const OFFLINE = "We couldn’t reach RoundPath. Check your connection and try again.";

export type AuthCallResult<T> = { ok: true; data: T } | { ok: false; error: string };

/** Calls a Better Auth client method and turns its error into a message for the person. */
export async function callAuth<T>(
  call: () => Promise<{ data: T | null; error: AuthError }>,
): Promise<AuthCallResult<T>> {
  try {
    const { data, error } = await call();
    if (error || data == null) {
      return { ok: false, error: (error?.code && MESSAGES[error.code]) || error?.message || "Something went wrong. Try again." };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, error: OFFLINE };
  }
}
