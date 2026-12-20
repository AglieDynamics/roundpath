import "server-only";
import { and, eq, isNull, lte } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { raiseInvestors, subscriptions, tasks, user, workspaceMembers, workspaces } from "@/db/schema";
import { canUse, computeAccess } from "@/lib/entitlements";
import { env } from "@/lib/env";
import { isoDate } from "@/lib/format";
import { absoluteUrl } from "@/lib/http";
import { enqueueJob, type JobPayload, type JobRegistry } from "@/lib/jobs/queue";
import { RAISE_INVESTOR_TASK } from "./tasks";
import { digestEmail, tasksForMember, type DigestTask } from "./tasks-digest";

const TASK_DIGEST = "raise.task_digest";

const digestPayload = z.object({ workspaceId: z.uuid() });

/** The subscription columns computeAccess reads. */
const subscriptionState = {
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
};

/** Emails each member their open tasks due today or overdue; members with none get nothing. */
async function sendTaskDigest(payload: JobPayload): Promise<void> {
  const { workspaceId } = digestPayload.parse(payload);
  const db = getDb();
  const [workspace] = await db
    .select({ name: workspaces.name, slug: workspaces.slug, kind: workspaces.kind, ...subscriptionState })
    .from(workspaces)
    .innerJoin(subscriptions, eq(subscriptions.workspaceId, workspaces.id))
    .where(eq(workspaces.id, workspaceId))
    .limit(1);
  // The plan may have lapsed between enqueueing and running; a lapsed workspace gets no digest.
  if (!workspace || workspace.kind !== "founder" || !canUse(computeAccess(workspace), "raise_crm")) return;

  const today = isoDate(new Date());
  const [members, rows] = await Promise.all([
    db
      .select({ userId: user.id, email: user.email, role: workspaceMembers.role })
      .from(workspaceMembers)
      .innerJoin(user, eq(user.id, workspaceMembers.userId))
      .where(eq(workspaceMembers.workspaceId, workspaceId)),
    db
      .select({ title: tasks.title, dueDate: tasks.dueDate, assigneeId: tasks.assigneeId, investorName: raiseInvestors.name })
      .from(tasks)
      .leftJoin(
        raiseInvestors,
        and(eq(tasks.relatedType, RAISE_INVESTOR_TASK), eq(raiseInvestors.id, tasks.relatedId), eq(raiseInvestors.workspaceId, workspaceId)),
      )
      .where(and(eq(tasks.workspaceId, workspaceId), isNull(tasks.doneAt), lte(tasks.dueDate, today))),
  ]);
  const due: DigestTask[] = rows.flatMap((t) => (t.dueDate ? [{ ...t, dueDate: t.dueDate }] : []));
  if (due.length === 0) return;

  const tasksUrl = absoluteUrl(`/w/${workspace.slug}/raise/tasks`, env.APP_URL);
  for (const member of members) {
    const mine = tasksForMember(member, due);
    if (mine.length === 0) continue;
    const { subject, text } = digestEmail({ workspaceName: workspace.name, tasks: mine, today, tasksUrl });
    await enqueueJob("email.send", { to: member.email, subject, text }, { dedupeKey: `${TASK_DIGEST}:${workspaceId}:${member.userId}:${today}` });
  }
}

export const taskJobHandlers: JobRegistry = {
  [TASK_DIGEST]: sendTaskDigest,
};

/**
 * Queues today's task digest for every founder workspace with full Raise CRM access
 * (read-only workspaces can't act on tasks). Run once a day; returns the number queued.
 */
export async function enqueueTaskDigests(): Promise<number> {
  const rows = await getDb()
    .select({ workspaceId: workspaces.id, ...subscriptionState })
    .from(workspaces)
    .innerJoin(subscriptions, eq(subscriptions.workspaceId, workspaces.id))
    .where(eq(workspaces.kind, "founder"));
  const today = isoDate(new Date());
  const eligible = rows.filter((row) => canUse(computeAccess(row), "raise_crm"));
  for (const row of eligible) {
    await enqueueJob(TASK_DIGEST, { workspaceId: row.workspaceId }, { dedupeKey: `${TASK_DIGEST}:${row.workspaceId}:${today}` });
  }
  return eligible.length;
}
