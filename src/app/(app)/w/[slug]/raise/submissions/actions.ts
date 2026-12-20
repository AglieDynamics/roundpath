"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { decks, raiseInvestors, submissions } from "@/db/schema";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult, type FieldErrors } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { isoDate } from "@/lib/format";
import { currentRound } from "@/lib/raise/add-investors";
import { SUBMISSION_CHANNELS, SUBMISSION_STATUSES, daysBetween } from "@/lib/raise/submission-rules";
import { scheduleSubmissionReminder } from "@/lib/raise/submissions";
import { authorizeWorkspace } from "@/lib/session";

const FEATURE = { feature: "raise_crm" } as const;

const blankToNull = (v: string) => (v.trim() === "" ? null : v.trim());

/** A calendar day no later than tomorrow (the founder may be a time zone ahead of the server). */
const pastDay = z.iso
  .date("Pick a date")
  .refine((d) => daysBetween(isoDate(new Date()), d) <= 1, "Pick a date that isn’t in the future");

const optionalText = (max: number) =>
  z.string().max(max, `Keep it under ${max} characters`).transform(blankToNull);

const optionalId = z.string().transform(blankToNull).pipe(z.uuid().nullable());

const submissionSchema = z
  .object({
    target: z.string().trim().min(1, "Add where you submitted").max(120, "Keep it under 120 characters"),
    channel: z.enum(SUBMISSION_CHANNELS, "Pick a channel"),
    submittedOn: pastDay,
    deckId: optionalId,
    raiseInvestorId: optionalId,
    status: z.enum(SUBMISSION_STATUSES, "Pick a status"),
    respondedOn: z.string().transform(blankToNull).pipe(pastDay.nullable()),
    decision: optionalText(120),
    reason: optionalText(1000),
    notes: optionalText(2000),
  })
  .refine((v) => !v.respondedOn || v.respondedOn >= v.submittedOn, {
    path: ["respondedOn"],
    message: "Use a date on or after the submission date",
  });

type SubmissionInput = z.input<typeof submissionSchema>;
type Submission = z.output<typeof submissionSchema>;

/** The deck and investor a submission points at must belong to the same workspace. */
async function checkReferences(workspaceId: string, data: Submission): Promise<FieldErrors | null> {
  const db = getDb();
  const errors: FieldErrors = {};
  if (data.deckId) {
    const [deck] = await db
      .select({ id: decks.id })
      .from(decks)
      .where(and(eq(decks.id, data.deckId), eq(decks.workspaceId, workspaceId)))
      .limit(1);
    if (!deck) errors.deckId = "That deck version was not found";
  }
  if (data.raiseInvestorId) {
    const [investor] = await db
      .select({ id: raiseInvestors.id })
      .from(raiseInvestors)
      .where(and(eq(raiseInvestors.id, data.raiseInvestorId), eq(raiseInvestors.workspaceId, workspaceId)))
      .limit(1);
    if (!investor) errors.raiseInvestorId = "That investor is no longer on your board";
  }
  return Object.keys(errors).length > 0 ? errors : null;
}

export async function createSubmissionAction(slug: string, input: SubmissionInput): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const parsed = submissionSchema.safeParse(input);
    if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
    const workspaceId = ctx.workspace.id;
    const refErrors = await checkReferences(workspaceId, parsed.data);
    if (refErrors) return fail("Check the highlighted fields.", refErrors);

    const round = await currentRound(workspaceId);
    const created = await getDb().transaction(async (tx) => {
      const [row] = await tx
        .insert(submissions)
        .values({ ...parsed.data, workspaceId, roundId: round?.id ?? null })
        .returning();
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "submission.create",
          targetType: "submission",
          targetId: row!.id,
          meta: { channel: row!.channel, status: row!.status },
        },
        tx,
      );
      return row!;
    });
    await scheduleSubmissionReminder(created);

    refresh();
    return ok({ id: created.id });
  } catch (error) {
    return toActionError(error);
  }
}

export async function updateSubmissionAction(slug: string, id: string, input: SubmissionInput): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const submissionId = z.uuid().safeParse(id);
    if (!submissionId.success) return fail("That submission was not found.");
    const parsed = submissionSchema.safeParse(input);
    if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
    const workspaceId = ctx.workspace.id;
    const refErrors = await checkReferences(workspaceId, parsed.data);
    if (refErrors) return fail("Check the highlighted fields.", refErrors);

    const updated = await getDb().transaction(async (tx) => {
      const where = and(eq(submissions.id, submissionId.data), eq(submissions.workspaceId, workspaceId));
      const [before] = await tx
        .select({ status: submissions.status, submittedOn: submissions.submittedOn })
        .from(submissions)
        .where(where)
        .for("update");
      if (!before) return null;
      const dateChanged = before.submittedOn !== parsed.data.submittedOn;
      const [row] = await tx
        .update(submissions)
        // A new submission date starts a new 14-day wait, so its reminder can go out again.
        .set({ ...parsed.data, ...(dateChanged ? { reminderSentAt: null } : {}) })
        .where(where)
        .returning();
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "submission.update",
          targetType: "submission",
          targetId: row!.id,
          meta: {
            status: before.status === row!.status ? row!.status : { from: before.status, to: row!.status },
            submittedOn: dateChanged ? { from: before.submittedOn, to: row!.submittedOn } : undefined,
          },
        },
        tx,
      );
      return row!;
    });
    if (!updated) return fail("That submission was not found.");
    // Covers a changed date and a submission moved back to waiting; the job dedupes and re-checks.
    if (!updated.reminderSentAt) await scheduleSubmissionReminder(updated);

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

export async function deleteSubmissionAction(slug: string, id: string): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const submissionId = z.uuid().safeParse(id);
    if (!submissionId.success) return fail("That submission was not found.");
    const workspaceId = ctx.workspace.id;

    const deleted = await getDb().transaction(async (tx) => {
      const [row] = await tx
        .delete(submissions)
        .where(and(eq(submissions.id, submissionId.data), eq(submissions.workspaceId, workspaceId)))
        .returning({ id: submissions.id, target: submissions.target });
      if (!row) return null;
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "submission.delete",
          targetType: "submission",
          targetId: row.id,
          meta: { target: row.target },
        },
        tx,
      );
      return row;
    });
    if (!deleted) return fail("That submission was already deleted.");

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}
