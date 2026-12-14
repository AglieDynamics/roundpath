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
