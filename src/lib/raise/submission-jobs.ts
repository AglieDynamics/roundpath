import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { submissions, subscriptions, user, workspaceMembers, workspaces } from "@/db/schema";
import { canUse, computeAccess } from "@/lib/entitlements";
import { env } from "@/lib/env";
import { date } from "@/lib/format";
import { absoluteUrl } from "@/lib/http";
import { enqueueJob, type JobPayload, type JobRegistry } from "@/lib/jobs/queue";
import { REMINDER_AFTER_DAYS, SUBMISSION_CHANNEL_LABEL, reminderDedupeKey } from "@/lib/raise/submission-rules";
import { SUBMISSION_REMINDER_JOB } from "@/lib/raise/submissions";

const reminderPayload = z.object({ submissionId: z.uuid(), submittedOn: z.iso.date() });

/** Raise CRM reminders are part of the paid plan; a lapsed workspace gets none. */
async function hasRaiseCrm(workspaceId: string): Promise<boolean> {
  const [sub] = await getDb()
    .select({
      plan: subscriptions.plan,
      status: subscriptions.status,
      seats: subscriptions.seats,
      trialPlan: subscriptions.trialPlan,
      trialEndsAt: subscriptions.trialEndsAt,
      trialUsedAt: subscriptions.trialUsedAt,
      readOnlyPlan: subscriptions.readOnlyPlan,
      readOnlyUntil: subscriptions.readOnlyUntil,
      cancelAtPeriodEnd: subscriptions.cancelAtPeriodEnd,
      currentPeriodEnd: subscriptions.currentPeriodEnd,
    })
    .from(subscriptions)
    .where(eq(subscriptions.workspaceId, workspaceId))
    .limit(1);
  return canUse(computeAccess(sub ?? null), "raise_crm");
}

/**
 * Emails every workspace member when a submission has had no reply for 14 days. The row is
 * re-checked and claimed atomically (still submitted or opened, no response date, no reminder
 * yet, same submission date), so a reschedule, a reply or a retry never sends twice.
 */
async function sendSubmissionReminder(payload: JobPayload): Promise<void> {
  const { submissionId, submittedOn } = reminderPayload.parse(payload);
  const db = getDb();

  const [pending] = await db
    .select({ workspaceId: submissions.workspaceId })
    .from(submissions)
    .where(eq(submissions.id, submissionId))
    .limit(1);
  if (!pending || !(await hasRaiseCrm(pending.workspaceId))) return;

  const [claimed] = await db
    .update(submissions)
    .set({ reminderSentAt: new Date() })
    .where(
      and(
        eq(submissions.id, submissionId),
        eq(submissions.submittedOn, submittedOn),
        inArray(submissions.status, ["submitted", "opened"]),
        isNull(submissions.respondedOn),
        isNull(submissions.reminderSentAt),
      ),
    )
    .returning({
      id: submissions.id,
      workspaceId: submissions.workspaceId,
      target: submissions.target,
      channel: submissions.channel,
      submittedOn: submissions.submittedOn,
    });
  if (!claimed) return;

  try {
    const [workspace] = await db
      .select({ slug: workspaces.slug })
      .from(workspaces)
      .where(eq(workspaces.id, claimed.workspaceId))
      .limit(1);
    const members = await db
      .select({ id: user.id, email: user.email })
      .from(workspaceMembers)
      .innerJoin(user, eq(user.id, workspaceMembers.userId))
      .where(eq(workspaceMembers.workspaceId, claimed.workspaceId));

    const url = absoluteUrl(`/w/${workspace!.slug}/raise/submissions`, env.APP_URL);
    const text = [
      `You submitted to ${claimed.target} (${SUBMISSION_CHANNEL_LABEL[claimed.channel]}) on ${date(claimed.submittedOn)}, and there's no reply recorded after ${REMINDER_AFTER_DAYS} days.`,
      "",
      "Follow up, or update the submission if you've heard back:",
      url,
    ].join("\n");

    for (const member of members) {
      await enqueueJob(
        "email.send",
        { to: member.email, subject: `No reply from ${claimed.target} in ${REMINDER_AFTER_DAYS} days`, text },
        { dedupeKey: `${reminderDedupeKey(claimed.id, claimed.submittedOn)}:${member.id}` },
      );
    }
  } catch (error) {
    // Release the claim so the job's retry can send the reminder.
    await db.update(submissions).set({ reminderSentAt: null }).where(eq(submissions.id, claimed.id));
    throw error;
  }
}

export const submissionJobHandlers: JobRegistry = {
  [SUBMISSION_REMINDER_JOB]: sendSubmissionReminder,
};
