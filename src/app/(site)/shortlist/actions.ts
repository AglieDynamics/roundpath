"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { updateShortlistItem } from "@/lib/directory/shortlist";
import { MAX_NOTE_LENGTH, SHORTLIST_STATUSES } from "@/lib/directory/shortlist-model";
import { investorIdSchema } from "@/lib/directory/types";
import { getCurrentUser } from "@/lib/session";

const updateSchema = z
  .object({
    investorId: investorIdSchema,
    status: z.enum(SHORTLIST_STATUSES).optional(),
    note: z
      .string()
      .trim()
      .max(MAX_NOTE_LENGTH, `Keep notes under ${MAX_NOTE_LENGTH} characters.`)
      .transform((n) => n || null)
      .optional(),
  })
  .refine((v) => v.status !== undefined || v.note !== undefined, "Change the status or the note.");

/** Updates the status or note of one investor on the signed-in person's shortlist. */
export async function updateShortlistItemAction(input: {
  investorId: string;
  status?: string;
  note?: string;
}): Promise<ActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return fail("Your session has ended. Sign in again.");
    const parsed = updateSchema.safeParse(input);
    if (!parsed.success) {
      const fieldErrors = zodFieldErrors(parsed.error);
      return fail(fieldErrors.note ?? "Check the status and note.", fieldErrors);
    }
    const { investorId, status, note } = parsed.data;
    const updated = await updateShortlistItem(user.id, investorId, { status, note });
    if (!updated) return fail("This investor is no longer on your shortlist.");
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}
