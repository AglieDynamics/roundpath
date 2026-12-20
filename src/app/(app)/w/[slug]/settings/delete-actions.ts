"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { confirmsWorkspaceName } from "@/lib/account/confirmation";
import { deleteWorkspace } from "@/lib/account/deletion";
import { fail, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { authorizeWorkspace } from "@/lib/session";

const confirmSchema = z.object({
  name: z.string().trim().min(1, "Type the workspace name to confirm").max(80, "Use 80 characters or fewer"),
});

/**
 * Deletes the workspace for everyone in it once an owner types its name, then returns to the
 * workspace list. Kept apart from actions.ts, which holds the everyday settings changes.
 */
export async function deleteWorkspaceAction(slug: string, input: { name: string }): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, { role: "owner" });
    const parsed = confirmSchema.safeParse(input);
    if (!parsed.success) return fail("Type the workspace name to confirm.", zodFieldErrors(parsed.error));
    if (!confirmsWorkspaceName(parsed.data.name, ctx.workspace.name)) {
      return fail("That isn’t the workspace name.", { name: "Type the name exactly as shown above." });
    }
    const result = await deleteWorkspace(ctx.user.id, ctx.workspace.id);
    if (!result.ok) return result;
  } catch (error) {
    return toActionError(error);
  }
  redirect("/app");
}
