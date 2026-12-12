import "server-only";
import { and, eq, isNotNull, isNull, lt, notExists } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { companyUpdates, portfolioCompanies, subscriptions, workspaces } from "@/db/schema";
import { canUse, computeAccess } from "@/lib/entitlements";
import { isoDate } from "@/lib/format";
import { enqueueJob, type JobPayload, type JobRegistry } from "@/lib/jobs/queue";
import { updateLinkUrl } from "./companies";
import { expectedPeriod, isPeriod, periodLabel, reminderDue, remindersOpen } from "./updates-rules";

const UPDATE_REMINDER = "portfolio.update_reminder";

const reminderPayload = z.object({ companyId: z.uuid(), period: z.string().refine(isPeriod) });

/** UTC midnight on the first day of the month after `period`: companies added before it owe that month. */
function afterPeriod(period: string): Date {
  const [year, month] = period.split("-").map(Number);
  return new Date(Date.UTC(year!, month!, 1));
}

/**
 * Emails the founder a link to post the month's update, unless it has arrived, updates are
 * off, the investor's plan no longer includes Portfolio, or a reminder went out in the last
 * week. The company is claimed by moving lastReminderAt from the value read, so concurrent
 * runs or retries never send twice; the claim is released if queueing the email fails.
 */
async function sendUpdateReminder(payload: JobPayload): Promise<void> {
  const { companyId, period } = reminderPayload.parse(payload);
  const db = getDb();
  const [company] = await db
    .select({
      name: portfolioCompanies.name,
      founderEmail: portfolioCompanies.founderEmail,
      updateSlug: portfolioCompanies.updateSlug,
      updatesEnabled: portfolioCompanies.updatesEnabled,
      lastReminderAt: portfolioCompanies.lastReminderAt,
      workspaceName: workspaces.name,
      workspaceKind: workspaces.kind,
      subscription: subscriptions,
    })
    .from(portfolioCompanies)
    .innerJoin(workspaces, eq(workspaces.id, portfolioCompanies.workspaceId))
    .leftJoin(subscriptions, eq(subscriptions.workspaceId, portfolioCompanies.workspaceId))
    .where(eq(portfolioCompanies.id, companyId))
    .limit(1);
  if (
    !company?.founderEmail ||
    !company.updatesEnabled ||
    company.workspaceKind !== "investor" ||
    !canUse(computeAccess(company.subscription), "portfolio")
  ) {
    return;
  }
  const [posted] = await db
    .select({ id: companyUpdates.id })
    .from(companyUpdates)
    .where(and(eq(companyUpdates.companyId, companyId), eq(companyUpdates.period, period)))
    .limit(1);
  const now = new Date();
  if (posted || !reminderDue(company.lastReminderAt, now)) return;

  const previous = company.lastReminderAt;
  const [claimed] = await db
    .update(portfolioCompanies)
    .set({ lastReminderAt: now })
    .where(
      and(
        eq(portfolioCompanies.id, companyId),
        previous ? eq(portfolioCompanies.lastReminderAt, previous) : isNull(portfolioCompanies.lastReminderAt),
      ),
    )
    .returning({ id: portfolioCompanies.id });
  if (!claimed) return;

  try {
    const month = periodLabel(period);
    const text = [
      `${company.workspaceName} asks for ${company.name}’s ${month} update.`,
      "",
      "MRR, burn, cash, runway, headcount, highlights and asks. It takes about five minutes and needs no account:",
      updateLinkUrl(company.updateSlug),
      "",
      "Already sent it? Then you can ignore this email.",
    ].join("\n");
    await enqueueJob(
      "email.send",
      { to: company.founderEmail, subject: `${company.workspaceName} asks for your ${month} update`, text },
      { dedupeKey: `${UPDATE_REMINDER}.email:${companyId}:${period}:${isoDate(now)}` },
    );
  } catch (error) {
    // Release the claim so the job's retry can send the reminder.
    await db.update(portfolioCompanies).set({ lastReminderAt: previous }).where(eq(portfolioCompanies.id, companyId));
    throw error;
  }
}

export const updatesJobHandlers: JobRegistry = {
  [UPDATE_REMINDER]: sendUpdateReminder,
};

/**
 * From the REMINDERS_FROM_DAY of each month, queues one reminder per company that still owes
 * last month's update: updates on, a founder email, added before that month ended, a plan
 * that includes Portfolio, and no reminder in the last week. Run daily; returns the number queued.
 */
export async function enqueueUpdateReminders(): Promise<number> {
  const now = new Date();
  const today = isoDate(now);
  if (!remindersOpen(today)) return 0;
  const period = expectedPeriod(today);
  const db = getDb();
  const rows = await db
    .select({
      companyId: portfolioCompanies.id,
      lastReminderAt: portfolioCompanies.lastReminderAt,
      subscription: subscriptions,
    })
    .from(portfolioCompanies)
    .innerJoin(workspaces, and(eq(workspaces.id, portfolioCompanies.workspaceId), eq(workspaces.kind, "investor")))
    .leftJoin(subscriptions, eq(subscriptions.workspaceId, portfolioCompanies.workspaceId))
    .where(
      and(
        eq(portfolioCompanies.updatesEnabled, true),
        isNotNull(portfolioCompanies.founderEmail),
        lt(portfolioCompanies.createdAt, afterPeriod(period)),
        notExists(
          db
            .select({ id: companyUpdates.id })
            .from(companyUpdates)
            .where(and(eq(companyUpdates.companyId, portfolioCompanies.id), eq(companyUpdates.period, period))),
        ),
      ),
    );
  const due = rows.filter((r) => canUse(computeAccess(r.subscription), "portfolio") && reminderDue(r.lastReminderAt, now));
  for (const row of due) {
    await enqueueJob(
      UPDATE_REMINDER,
      { companyId: row.companyId, period },
      { dedupeKey: `${UPDATE_REMINDER}:${row.companyId}:${period}` },
    );
  }
  return due.length;
}
