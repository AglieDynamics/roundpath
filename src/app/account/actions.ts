"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { confirmsEmail } from "@/lib/account/confirmation";
import { clearSessionCookies, deleteAccount } from "@/lib/account/deletion";
import { fail, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { getCurrentUser } from "@/lib/session";

const confirmSchema = z.object({
  email: z.string().trim().min(1, "Type your email to confirm").max(320, "That’s longer than any email address"),
});

/**
 * Deletes the signed-in person's account once they type their email, then signs them out
 * and leaves for the home page. The rules (lib/account/deletion-rules) decide what goes.
 */
export async function deleteAccountAction(input: { email: string }): Promise<ActionResult> {
  try {
    const person = await getCurrentUser();
    if (!person) return fail("Your session has ended. Sign in again.");
    const parsed = confirmSchema.safeParse(input);
    if (!parsed.success) return fail("Type your email to confirm.", zodFieldErrors(parsed.error));
    if (!confirmsEmail(parsed.data.email, person.email)) {
      return fail("That isn’t your email.", { email: "Type the email you sign in with, as shown above." });
    }
    const result = await deleteAccount(person);
    if (!result.ok) return result;
    await clearSessionCookies();
  } catch (error) {
    return toActionError(error);
  }
  redirect("/");
}
