"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { raiseInvestors, tasks, workspaceMembers } from "@/db/schema";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { optionalDay, requiredText } from "@/lib/raise/input";
import { RAISE_INVESTOR_TASK } from "@/lib/raise/tasks";
import { authorizeWorkspace } from "@/lib/session";

const FEATURE = { feature: "raise_crm" } as const;
const GONE = "This task was already removed. Reload the page.";

const optionalId = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : v));

const taskSchema = z.object({
  title: requiredText(200, "Say what needs doing"),
  dueDate: optionalDay,
  assigneeId: optionalId.pipe(z.string().max(100).nullable()),
  raiseInvestorId: optionalId.pipe(z.uuid("Pick an investor from the list").nullable()),
});

/** Adds a task, optionally due on a day, assigned to a member and about a board investor. */
export async function createTaskAction(slug: string, formData: FormData): Promise<ActionResult> {
  const parsed = taskSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const { title, dueDate, assigneeId, raiseInvestorId } = parsed.data;
    const db = getDb();
    if (assigneeId) {
      const [member] = await db
        .select({ userId: workspaceMembers.userId })
        .from(workspaceMembers)
        .where(and(eq(workspaceMembers.workspaceId, ctx.workspace.id), eq(workspaceMembers.userId, assigneeId)))
        .limit(1);
      if (!member) return fail("Check the highlighted fields.", { assigneeId: "Pick someone in this workspace" });
    }
    if (raiseInvestorId) {
      const [card] = await db
        .select({ id: raiseInvestors.id })
        .from(raiseInvestors)
        .where(and(eq(raiseInvestors.id, raiseInvestorId), eq(raiseInvestors.workspaceId, ctx.workspace.id)))
        .limit(1);
      if (!card) return fail("Check the highlighted fields.", { raiseInvestorId: "This investor is no longer on your board" });
    }
    await db.insert(tasks).values({
      workspaceId: ctx.workspace.id,
      title,
      dueDate,
      assigneeId,
      relatedType: raiseInvestorId ? RAISE_INVESTOR_TASK : null,
      relatedId: raiseInvestorId,
      createdBy: ctx.user.id,
    });
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

/** Marks a task done, or open again. */
export async function setTaskDoneAction(slug: string, taskId: string, done: boolean): Promise<ActionResult> {
  if (!z.uuid().safeParse(taskId).success || typeof done !== "boolean") return fail(GONE);
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const updated = await getDb()
      .update(tasks)
      .set({ doneAt: done ? new Date() : null })
      .where(and(eq(tasks.id, taskId), eq(tasks.workspaceId, ctx.workspace.id)))
      .returning({ id: tasks.id });
    if (updated.length === 0) return fail(GONE);
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

export async function deleteTaskAction(slug: string, taskId: string): Promise<ActionResult> {
  if (!z.uuid().safeParse(taskId).success) return fail(GONE);
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const removed = await getDb()
      .delete(tasks)
      .where(and(eq(tasks.id, taskId), eq(tasks.workspaceId, ctx.workspace.id)))
      .returning({ id: tasks.id });
    if (removed.length === 0) return fail(GONE);
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}
