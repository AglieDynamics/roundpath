/**
 * What a person types to confirm a deletion. Pure and small, so the confirmation dialogs check
 * it as they type and the actions check it again.
 */
import { normalizeEmail } from "@/lib/members/rules";

/** The email typed to confirm an account deletion; case and surrounding spaces don’t matter. */
export function confirmsEmail(typed: string, email: string): boolean {
  return normalizeEmail(typed) === normalizeEmail(email);
}

/** The name typed to confirm a workspace deletion: exact, apart from surrounding spaces. */
export function confirmsWorkspaceName(typed: string, name: string): boolean {
  return typed.trim() === name.trim();
}

/** How long after signing in an account without a password may be deleted without signing in again. */
export const RECENT_SIGN_IN_MINUTES = 10;

/**
 * What else deleting an account needs besides the typed email: the password, for accounts that
 * have one; otherwise (social sign-in only) a sign-in from the last few minutes, or a new one.
 */
export type AccountReauth = "password" | "recent_sign_in" | "sign_in_again";

export function accountReauth(input: { hasPassword: boolean; signedInAt: Date | null; now: Date }): AccountReauth {
  if (input.hasPassword) return "password";
  if (!input.signedInAt) return "sign_in_again";
  const ageMs = input.now.getTime() - input.signedInAt.getTime();
  return ageMs >= 0 && ageMs < RECENT_SIGN_IN_MINUTES * 60_000 ? "recent_sign_in" : "sign_in_again";
}
