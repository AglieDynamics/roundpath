"use server";

import { refresh } from "next/cache";
import { fail, ok, toActionError, type ActionResult } from "@/lib/action-result";
import { authorizeWorkspace } from "@/lib/session";
import { startTrial } from "@/lib/workspaces";

/** Starts the workspace's one 14-day trial. Owners only. */
export async function startTrialAction(slug: string): Promise<ActionResult<{ endsAt: string }>> {
  try {
    const ctx = await authorizeWorkspace(slug, { role: "owner" });
    const result = await startTrial(ctx.workspace.id, ctx.workspace.kind, ctx.user.id);
    if (!result.ok) return fail(result.error);
    refresh();
    return ok({ endsAt: result.endsAt.toISOString() });
  } catch (error) {
    return toActionError(error);
  }
}
