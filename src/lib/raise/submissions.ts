import "server-only";
import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { decks, raiseInvestors, submissions } from "@/db/schema";
import { enqueueJob } from "@/lib/jobs/queue";
import {
  isAwaitingReply,
  reminderDedupeKey,
  reminderRunAt,
  type SubmissionChannel,
  type SubmissionStatus,
} from "@/lib/raise/submission-rules";

export const SUBMISSION_REMINDER_JOB = "raise.submission_reminder";

export type SubmissionRow = {
  id: string;
  target: string;
  channel: SubmissionChannel;
  submittedOn: string;
  status: SubmissionStatus;
  respondedOn: string | null;
  decision: string | null;
  reason: string | null;
  notes: string | null;
  deckId: string | null;
  deckLabel: string | null;
  deckVersion: number | null;
  raiseInvestorId: string | null;
  investorName: string | null;
};

export async function listSubmissions(workspaceId: string): Promise<SubmissionRow[]> {
  return getDb()
    .select({
      id: submissions.id,
      target: submissions.target,
      channel: submissions.channel,
      submittedOn: submissions.submittedOn,
      status: submissions.status,
      respondedOn: submissions.respondedOn,
      decision: submissions.decision,
      reason: submissions.reason,
      notes: submissions.notes,
      deckId: submissions.deckId,
      deckLabel: decks.label,
      deckVersion: decks.version,
      raiseInvestorId: submissions.raiseInvestorId,
      investorName: raiseInvestors.name,
    })
    .from(submissions)
    .leftJoin(decks, eq(decks.id, submissions.deckId))
    .leftJoin(raiseInvestors, eq(raiseInvestors.id, submissions.raiseInvestorId))
    .where(eq(submissions.workspaceId, workspaceId))
    .orderBy(desc(submissions.submittedOn), desc(submissions.createdAt));
}

/**
 * Schedules the no-reply reminder for an unanswered submission: 09:00 UTC, 14 days after the
 * submission date. Deduped per submission and date; the handler re-checks the row when it runs.
 */
export async function scheduleSubmissionReminder(s: {
  id: string;
  submittedOn: string;
  status: SubmissionStatus;
  respondedOn: string | null;
}): Promise<void> {
  if (!isAwaitingReply(s)) return;
  await enqueueJob(
    SUBMISSION_REMINDER_JOB,
    { submissionId: s.id, submittedOn: s.submittedOn },
    { runAt: reminderRunAt(s.submittedOn), dedupeKey: reminderDedupeKey(s.id, s.submittedOn) },
  );
}
