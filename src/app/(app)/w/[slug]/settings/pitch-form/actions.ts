"use server";

import { and, eq, ne } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { files, pitchForms } from "@/db/schema";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { beginUpload, finishUpload, UPLOAD_RULES } from "@/lib/files";
import { pitchFormSettingsSchema, type PitchFormSettingsInput } from "@/lib/intake/form-rules";
import { attachLogo, deleteReplacedLogo, removeLogo } from "@/lib/intake/logo";
import { authorizeWorkspace, type WorkspaceContext } from "@/lib/session";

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
          meta: {
            slug: settings.slug,
            active: settings.active,
            questions: settings.questions.length,
            shareScorecardWithFounder: settings.shareScorecardWithFounder,
          },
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

// ---------- logo ----------

const LOGO = UPLOAD_RULES.logo;

/** Members of an investor workspace with the hosted form on their plan. */
async function formEditor(slug: string): Promise<WorkspaceContext | null> {
  const ctx = await authorizeWorkspace(slug, { feature: "hosted_form" });
  return ctx.workspace.kind === "investor" ? ctx : null;
}

const beginLogoSchema = z.object({
  filename: z.string().trim().min(1, "Choose a file").max(200),
  contentType: z.enum(LOGO.types, `Use a ${LOGO.label}.`),
  sizeBytes: z.number().int().positive().max(LOGO.maxBytes, `That image is too large. Use a ${LOGO.label}.`),
});

/** Registers a pending logo file and returns the presigned URL the browser uploads it to. */
export async function beginLogoUploadAction(
  slug: string,
  input: z.input<typeof beginLogoSchema>,
): Promise<ActionResult<{ fileId: string; uploadUrl: string }>> {
  try {
    const ctx = await formEditor(slug);
    if (!ctx) return fail("Pitch forms are for investor workspaces.");
    const parsed = beginLogoSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? `Use a ${LOGO.label}.`);
    return ok(await beginUpload({ workspaceId: ctx.workspace.id, userId: ctx.user.id, purpose: "logo", ...parsed.data }));
  } catch (error) {
    return toActionError(error);
  }
}

/**
 * Verifies the uploaded logo (size and image signature), then puts it on the form in place of
 * the previous one, whose file is deleted.
 */
export async function finishLogoUploadAction(slug: string, fileId: string): Promise<ActionResult<{ fileId: string }>> {
  try {
    const ctx = await formEditor(slug);
    if (!ctx) return fail("Pitch forms are for investor workspaces.");
    const id = z.uuid().safeParse(fileId);
    if (!id.success) return fail("That upload was not found. Upload the logo again.");
    const workspaceId = ctx.workspace.id;
    const [pending] = await getDb()
      .select({ purpose: files.purpose, uploadedBy: files.uploadedBy })
      .from(files)
      .where(and(eq(files.id, id.data), eq(files.workspaceId, workspaceId)))
      .limit(1);
    if (pending?.purpose !== "logo" || pending.uploadedBy !== ctx.user.id) return fail("That upload was not found. Upload the logo again.");
    const ready = await finishUpload(workspaceId, id.data);
    const change = await attachLogo(workspaceId, ready.id, ctx.user.id);
    if (!change.ok) return fail(change.reason);
    await deleteReplacedLogo(change.replacedKey);
    refresh();
    return ok({ fileId: ready.id });
  } catch (error) {
    return toActionError(error);
  }
}

/** Takes the logo off the form; the form shows the investor's name alone again. */
export async function removeLogoAction(slug: string): Promise<ActionResult> {
  try {
    const ctx = await formEditor(slug);
    if (!ctx) return fail("Pitch forms are for investor workspaces.");
    const change = await removeLogo(ctx.workspace.id, ctx.user.id);
    if (!change.ok) return fail(change.reason);
    await deleteReplacedLogo(change.replacedKey);
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}
