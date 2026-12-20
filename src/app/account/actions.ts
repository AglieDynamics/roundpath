"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { confirmsEmail } from "@/lib/account/confirmation";
import { clearSessionCookies, deleteAccount } from "@/lib/account/deletion";
import { confirmIdentity } from "@/lib/account/reauth";
import { fail, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { getCurrentUser } from "@/lib/session";

const confirmSchema = z.object({
  email: z.string().trim().min(1, "Type your email to confirm").max(320, "That’s longer than any email address"),
  /** Empty for accounts without a password, which need a recent sign-in instead. */
  password: z.string().max(1024, "That’s longer than any password here"),
});

/**
 * Deletes the signed-in person's account once they type their email and prove it's them
 * (their password, or a sign-in from the last few minutes), then signs them out and leaves
 * for the home page. The rules (lib/account/deletion-rules) decide what goes.
 */
export async function deleteAccountAction(input: z.input<typeof confirmSchema>): Promise<ActionResult> {
  try {
    const person = await getCurrentUser();
    if (!person) return fail("Your session has ended. Sign in again.");
    const parsed = confirmSchema.safeParse(input);
    if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
    if (!confirmsEmail(parsed.data.email, person.email)) {
      return fail("That isn’t your email.", { email: "Type the email you sign in with, as shown above." });
    }
    const identity = await confirmIdentity(person.id, parsed.data.password);
    if (!identity.ok) return identity;
    const result = await deleteAccount(person);
    if (!result.ok) return result;
    await clearSessionCookies();
  } catch (error) {
    return toActionError(error);
  }
  redirect("/");
}
