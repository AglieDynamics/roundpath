"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import { outreach, raiseInvestors, tasks } from "@/db/schema";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { optionalAmount, optionalDay, optionalEmail, optionalText, requiredText } from "@/lib/raise/input";
import { OUTREACH_DIRECTIONS, OUTREACH_KINDS } from "@/lib/raise/outreach-kinds";
import { RAISE_INVESTOR_TASK } from "@/lib/raise/tasks";
import { authorizeWorkspace } from "@/lib/session";

const FEATURE = { feature: "raise_crm" } as const;
const GONE = "This investor is no longer on your board.";

const detailsSchema = z.object({
  contactName: optionalText(120),
  contactEmail: optionalEmail,
  warmIntroPath: optionalText(300),
  amountTargeted: optionalAmount,
  amountCommitted: optionalAmount,
  nextStep: optionalText(200),
  dueDate: optionalDay,
  passReason: optionalText(300),
  notes: optionalText(5000),
});

/**
 * Saves an investor's contact, amounts, next step, pass reason and notes. A changed contact
 * email is audited: connected mailboxes log mail with it only once their owners confirm it.
 */
export async function updateInvestorAction(slug: string, id: string, formData: FormData): Promise<ActionResult> {
  const parsed = detailsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
  if (!z.uuid().safeParse(id).success) return fail(GONE);
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const saved = await getDb().transaction(async (tx) => {
      const scope = and(eq(raiseInvestors.id, id), eq(raiseInvestors.workspaceId, ctx.workspace.id));
      const [before] = await tx.select({ contactEmail: raiseInvestors.contactEmail }).from(raiseInvestors).where(scope).for("update");
      if (!before) return false;
      await tx.update(raiseInvestors).set(parsed.data).where(scope);
      if (before.contactEmail !== parsed.data.contactEmail) {
        await recordAudit(
          {
            workspaceId: ctx.workspace.id,
            actorType: "user",
            actorId: ctx.user.id,
            action: "raise_investor.contact_email_change",
            targetType: "raise_investor",
            targetId: id,
            meta: { from: before.contactEmail, to: parsed.data.contactEmail },
          },
          tx,
        );
      }
      return true;
    });
    if (!saved) return fail(GONE);
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

const outreachSchema = z.object({
  kind: z.enum(OUTREACH_KINDS, "Pick what happened"),
  /** The browser turns the picked day into a moment in the person's own time zone. */
  occurredAt: z.iso.datetime({ offset: true, error: "Pick the date it happened" }),
  direction: z
    .literal("")
    .transform(() => null)
    .or(z.enum(OUTREACH_DIRECTIONS)),
  summary: requiredText(2000, "Add a short summary"),
});

/** Logs an email, call, meeting or note with an investor. */
export async function addOutreachAction(slug: string, raiseInvestorId: string, formData: FormData): Promise<ActionResult> {
  const parsed = outreachSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
  if (!z.uuid().safeParse(raiseInvestorId).success) return fail(GONE);
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const db = getDb();
    const [card] = await db
      .select({ id: raiseInvestors.id })
      .from(raiseInvestors)
      .where(and(eq(raiseInvestors.id, raiseInvestorId), eq(raiseInvestors.workspaceId, ctx.workspace.id)))
      .limit(1);
    if (!card) return fail(GONE);
    await db.insert(outreach).values({
      workspaceId: ctx.workspace.id,
      raiseInvestorId: card.id,
      kind: parsed.data.kind,
      occurredAt: new Date(parsed.data.occurredAt),
      direction: parsed.data.direction,
      summary: parsed.data.summary,
      source: "manual",
      createdBy: ctx.user.id,
    });
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

/** Removes an outreach entry. */
export async function deleteOutreachAction(slug: string, outreachId: string): Promise<ActionResult> {
  if (!z.uuid().safeParse(outreachId).success) return fail("This entry was already removed.");
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const removed = await getDb()
      .delete(outreach)
      .where(and(eq(outreach.id, outreachId), eq(outreach.workspaceId, ctx.workspace.id)))
      .returning({ id: outreach.id });
    if (removed.length === 0) return fail("This entry was already removed.");
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

/**
 * Deletes an investor from the board with its outreach log and stage history. Tasks about
 * the investor stay on the task list, unlinked. Recorded learning outcomes stay (they hold
 * no identifying content). Redirects to the board.
 */
export async function deleteInvestorAction(slug: string, id: string): Promise<ActionResult> {
  if (!z.uuid().safeParse(id).success) return fail(GONE);
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const removed = await getDb().transaction(async (tx) => {
      const [card] = await tx
        .delete(raiseInvestors)
        .where(and(eq(raiseInvestors.id, id), eq(raiseInvestors.workspaceId, ctx.workspace.id)))
        .returning({ id: raiseInvestors.id, name: raiseInvestors.name, investorId: raiseInvestors.investorId });
      if (!card) return false;
      await tx
        .update(tasks)
        .set({ relatedType: null, relatedId: null })
        .where(and(eq(tasks.workspaceId, ctx.workspace.id), eq(tasks.relatedType, RAISE_INVESTOR_TASK), eq(tasks.relatedId, card.id)));
      await recordAudit(
        {
          workspaceId: ctx.workspace.id,
          actorType: "user",
          actorId: ctx.user.id,
          action: "raise_investor.delete",
          targetType: "raise_investor",
          targetId: card.id,
          meta: { name: card.name, investorId: card.investorId },
        },
        tx,
      );
      return true;
    });
    if (!removed) return fail(GONE);
  } catch (error) {
    return toActionError(error);
  }
  redirect(`/w/${slug}/raise`);
}
