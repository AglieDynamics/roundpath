"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { workspaces } from "@/db/schema";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { authorizeWorkspace } from "@/lib/session";

const renameSchema = z.object({
  name: z.string().trim().min(2, "Use at least 2 characters").max(80, "Use 80 characters or fewer"),
});

/** Renames the workspace. The slug stays the same so links keep working. Owners only. */
export async function renameWorkspaceAction(slug: string, input: { name: string }): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, { role: "owner" });
    const parsed = renameSchema.safeParse(input);
    if (!parsed.success) return fail("Check the workspace name.", zodFieldErrors(parsed.error));
    const { name } = parsed.data;
    if (name !== ctx.workspace.name) {
      await getDb().transaction(async (tx) => {
        await tx.update(workspaces).set({ name }).where(eq(workspaces.id, ctx.workspace.id));
        await recordAudit(
          {
            workspaceId: ctx.workspace.id,
            actorType: "user",
            actorId: ctx.user.id,
            action: "workspace.rename",
            targetType: "workspace",
            targetId: ctx.workspace.id,
            meta: { from: ctx.workspace.name, to: name },
          },
          tx,
        );
      });
    }
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}
