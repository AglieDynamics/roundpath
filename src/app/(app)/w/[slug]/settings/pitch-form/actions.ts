"use server";

import { and, eq, ne } from "drizzle-orm";
import { refresh } from "next/cache";
import { getDb } from "@/db";
import { pitchForms } from "@/db/schema";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { pitchFormSettingsSchema, type PitchFormSettingsInput } from "@/lib/intake/form-rules";
import { authorizeWorkspace } from "@/lib/session";

const TAKEN = "That link is taken. Try another.";

/** Postgres unique violation, possibly wrapped by the query layer. */
function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth++) {
    if ("code" in current && current.code === "23505") return true;
    current = current.cause;
  }
  return false;
}

/** Creates or updates the workspace's pitch form. Members with the hosted form on their plan. */
export async function savePitchFormAction(slug: string, input: PitchFormSettingsInput): Promise<ActionResult<{ slug: string }>> {
  try {
    const ctx = await authorizeWorkspace(slug, { feature: "hosted_form" });
    if (ctx.workspace.kind !== "investor") return fail("Pitch forms are for investor workspaces.");
    const parsed = pitchFormSettingsSchema.safeParse(input);
    if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
    const settings = parsed.data;
    const workspaceId = ctx.workspace.id;

    const saved = await getDb().transaction(async (tx) => {
      const [taken] = await tx
        .select({ workspaceId: pitchForms.workspaceId })
        .from(pitchForms)
        .where(and(eq(pitchForms.slug, settings.slug), ne(pitchForms.workspaceId, workspaceId)))
        .limit(1);
      if (taken) return false;
      await tx
        .insert(pitchForms)
        .values({ workspaceId, ...settings })
        .onConflictDoUpdate({ target: pitchForms.workspaceId, set: { ...settings, updatedAt: new Date() } });
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "pitch_form.update",
          targetType: "pitch_form",
          targetId: workspaceId,
          meta: { slug: settings.slug, active: settings.active, questions: settings.questions.length },
        },
        tx,
      );
      return true;
    });
    if (!saved) return fail(TAKEN, { slug: TAKEN });
    refresh();
    return ok({ slug: settings.slug });
  } catch (error) {
    // Two workspaces claiming the same link at once: the database's unique index decides.
    if (isUniqueViolation(error)) return fail(TAKEN, { slug: TAKEN });
    return toActionError(error);
  }
}
