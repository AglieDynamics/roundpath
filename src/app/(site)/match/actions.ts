"use server";

import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { matchInputSchema } from "@/lib/match/params";
import type { MatchInput } from "@/lib/match/score";
import { saveMatchProfile } from "@/lib/match/server";
import { getCurrentUser } from "@/lib/session";

/**
 * Keeps the signed-in person's latest Match input, so a bare /match link and the pipeline
 * pick it up again. Nothing on the page reads it while it is open, so there is no refresh.
 */
export async function saveMatchProfileAction(input: MatchInput): Promise<ActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return fail("Sign in to keep your Match profile.");
    const parsed = matchInputSchema.safeParse(input);
    if (!parsed.success) return fail("Check the Match inputs.", zodFieldErrors(parsed.error));
    await saveMatchProfile(user.id, parsed.data);
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}
