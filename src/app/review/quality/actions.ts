"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb, type Tx } from "@/db";
import { qualitySamples } from "@/db/schema";
import { fail, ok, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { evaluationViewFor } from "@/lib/evaluate/orders";
import { authorizeStaff, canSeeQuality, ReviewRejected, toReviewActionError, type StaffContext } from "@/lib/review/access";
import { GRADES } from "@/lib/review/console";
import { loadGates } from "@/lib/review/orders";
import { lockSample } from "@/lib/review/quality";
import { rosterEntry } from "@/lib/review/roster";
import { checkSecondReader, gradeDistance, isDisagreement } from "@/lib/review/rules";

const orderIdSchema = z.uuid();
const NOTES_MAX = 4_000;

async function authorizeQuality(opts: { lead?: boolean } = {}): Promise<StaffContext> {
  const staff = await authorizeStaff(opts);
  if (!canSeeQuality(staff)) throw new ReviewRejected("Quality sampling is run by leads and partners.");
  return staff;
}

async function lockOrReject(tx: Tx, staff: StaffContext, orderId: string) {
  const sample = await lockSample(tx, staff, orderId);
  if (!sample) throw new ReviewRejected("That sampled report was not found.");
  return sample;
}

function audit(tx: Tx, staff: StaffContext, sample: { orderId: string; workspaceId: string }, action: string, meta: Record<string, unknown>) {
  return recordAudit(
    { workspaceId: sample.workspaceId, actorType: "staff", actorId: staff.user.id, action, targetType: "evaluation_order", targetId: sample.orderId, meta },
    tx,
  );
}

/** A lead gives a sampled report to a second partner who signed neither G5 nor G6 on it. */
export async function assignSecondReaderAction(orderId: string, userId: string): Promise<ActionResult> {
  try {
    const staff = await authorizeQuality({ lead: true });
    const id = orderIdSchema.safeParse(orderId);
    if (!id.success) return fail("That sampled report was not found.");
    const reviewer = await rosterEntry(userId);
    if (!reviewer) return fail("Pick a partner from the roster.");

    await getDb().transaction(async (tx) => {
      const sample = await lockOrReject(tx, staff, id.data);
      if (sample.completedAt) throw new ReviewRejected("The second read is already recorded.");
      const check = checkSecondReader({ reviewer, gates: await loadGates(sample.orderId, tx) });
      if (!check.ok) throw new ReviewRejected(check.reason);
      await tx.update(qualitySamples).set({ secondPartnerId: reviewer.userId }).where(eq(qualitySamples.orderId, sample.orderId));
      await audit(tx, staff, sample, "review.quality_assign", { secondPartnerId: reviewer.userId, previous: sample.secondPartnerId });
    });
    refresh();
    return ok(null);
  } catch (error) {
    return toReviewActionError(error);
  }
}

const readSchema = z.object({
  grade: z.enum(GRADES, "Pick your grade"),
  notes: z.string().trim().min(1, "Say what you saw differently, or that you agree").max(NOTES_MAX),
});

/**
 * The second partner records their grade and notes. The distance from the released grade is
 * stored; more than one grade apart is a disagreement for the weekly discussion.
 */
export async function recordSecondReadAction(orderId: string, input: z.input<typeof readSchema>): Promise<ActionResult<{ disagreement: boolean }>> {
  try {
    const staff = await authorizeQuality();
    const id = orderIdSchema.safeParse(orderId);
    const parsed = readSchema.safeParse(input);
    if (!id.success) return fail("That sampled report was not found.");
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check your read.", zodFieldErrors(parsed.error));
    const { grade, notes } = parsed.data;

    const released = await evaluationViewFor(id.data);
    if (!released) return fail("That report has no draft to compare with.");
    const difference = gradeDistance(released.grade, grade);

    await getDb().transaction(async (tx) => {
      const sample = await lockOrReject(tx, staff, id.data);
      if (sample.secondPartnerId !== staff.user.id) throw new ReviewRejected("Only the partner assigned to this second read can record it.");
      if (sample.completedAt) throw new ReviewRejected("Your second read is already recorded.");
      await tx
        .update(qualitySamples)
        .set({ gradeDifference: difference, secondGrade: grade, notes, completedAt: new Date() })
        .where(eq(qualitySamples.orderId, sample.orderId));
      await audit(tx, staff, sample, "review.quality_read", { grade, releasedGrade: released.grade, difference, disagreement: isDisagreement(difference) });
    });
    refresh();
    return ok({ disagreement: isDisagreement(difference) });
  } catch (error) {
    return toReviewActionError(error);
  }
}

/** A lead marks a disagreement as discussed at the weekly review. */
export async function markDiscussedAction(orderId: string): Promise<ActionResult> {
  try {
    const staff = await authorizeQuality({ lead: true });
    const id = orderIdSchema.safeParse(orderId);
    if (!id.success) return fail("That sampled report was not found.");

    await getDb().transaction(async (tx) => {
      const sample = await lockOrReject(tx, staff, id.data);
      if (sample.gradeDifference === null || !isDisagreement(sample.gradeDifference)) throw new ReviewRejected("Only disagreements are discussed.");
      if (sample.discussedAt) return;
      await tx.update(qualitySamples).set({ discussedAt: new Date() }).where(eq(qualitySamples.orderId, sample.orderId));
      await audit(tx, staff, sample, "review.quality_discussed", { gradeDifference: sample.gradeDifference });
    });
    refresh();
    return ok(null);
  } catch (error) {
    return toReviewActionError(error);
  }
}
