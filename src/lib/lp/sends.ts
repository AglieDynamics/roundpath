import "server-only";
import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { lpCommitments, lpReports, lps, reportSends, vehicles, workspaces } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { sendEmail } from "@/lib/email";
import { enqueueJob } from "@/lib/jobs/queue";
import type { WorkspaceContext } from "@/lib/session";
import { inviteInstructions, newInviteToken, portalInviteUrl, portalUrl } from "./emails";
import { parsePeriod } from "./periods";
import { INVITE_TTL_DAYS, letterRecipients, portalState } from "./rules";
import type { ReportFigures } from "./template";

/**
 * Sending published reports to LPs. Each LP gets one email listing their new documents with
 * a link to the portal (or a portal invite when they haven't joined). Every report and LP
 * pair is logged in report_sends: queued when the email is queued, then sent or failed once
 * the `lp.report_email` job has run.
 */

export const REPORT_EMAIL_JOB = "lp.report_email";

const reportEmailPayload = z.object({
  sendIds: z.array(z.uuid()).min(1).max(200),
  link: z.url(),
  /** The link is a new portal invite. */
  invite: z.boolean(),
  /** The LP hasn't joined but holds an earlier invite that still works; the link is the portal sign-in. */
  openInvite: z.boolean(),
});
type ReportEmailPayload = z.infer<typeof reportEmailPayload>;

type Recipient = { lpId: string; name: string; email: string };

/**
 * Who receives each report: a letter goes to every LP committed to its vehicle by the date
 * its figures were taken, a statement to its own LP. Keyed by report id.
 */
async function reportRecipients(
  workspaceId: string,
  reports: readonly { id: string; vehicleId: string; lpId: string | null; figures: ReportFigures }[],
): Promise<Map<string, Recipient[]>> {
  const db = getDb();
  const letterVehicles = [...new Set(reports.filter((r) => r.lpId == null).map((r) => r.vehicleId))];
  const statementLps = [...new Set(reports.flatMap((r) => (r.lpId ? [r.lpId] : [])))];
  const recipientColumns = { lpId: lps.id, name: lps.name, email: lps.email };
  const [committed, own] = await Promise.all([
    letterVehicles.length > 0
      ? db
          .select({ vehicleId: lpCommitments.vehicleId, committedOn: lpCommitments.committedOn, ...recipientColumns })
          .from(lpCommitments)
          .innerJoin(lps, and(eq(lps.id, lpCommitments.lpId), eq(lps.workspaceId, workspaceId)))
          .where(inArray(lpCommitments.vehicleId, letterVehicles))
          .orderBy(asc(lps.name))
      : Promise.resolve([]),
    statementLps.length > 0
      ? db.select(recipientColumns).from(lps).where(and(eq(lps.workspaceId, workspaceId), inArray(lps.id, statementLps)))
      : Promise.resolve([]),
  ]);
  const toRecipient = (r: Recipient): Recipient => ({ lpId: r.lpId, name: r.name, email: r.email });
  return new Map(
    reports.map((report) => [
      report.id,
      report.lpId == null ? letterRecipients(report, committed).map(toRecipient) : own.filter((o) => o.lpId === report.lpId).map(toRecipient),
    ]),
  );
}

export type QueueSendsOutcome =
  | { ok: true; recipients: number; invited: number; skipped: number }
  | { ok: false; reason: "not_found" | "not_published" | "no_recipients" | "already_sent" };

/** Report and LP pairs already sent, or queued to be, are skipped unless resending. */
const DELIVERED_STATUSES = ["sent", "queued"] as const;

/**
 * Queues one email per LP for the given published reports and logs every report and LP pair.
 * Sending again is safe: a pair already sent (or queued) is skipped unless `resend` is set,
 * and `skipped` counts the LPs left out that way. An LP who hasn't joined the portal gets a
 * new invite only when they have none or theirs expired; with an invite still open, the
 * email points to the portal sign-in instead of replacing it.
 */
export async function queueReportSends(
  ctx: WorkspaceContext,
  reportIds: readonly string[],
  opts: { resend: boolean },
): Promise<QueueSendsOutcome> {
  const workspaceId = ctx.workspace.id;
  const db = getDb();
  const ids = [...new Set(reportIds)];
  const reports = await db
    .select({
      id: lpReports.id,
      vehicleId: lpReports.vehicleId,
      lpId: lpReports.lpId,
      figures: lpReports.figures,
      publishedAt: lpReports.publishedAt,
    })
    .from(lpReports)
    .where(and(eq(lpReports.workspaceId, workspaceId), inArray(lpReports.id, ids)));
  if (reports.length !== ids.length) return { ok: false, reason: "not_found" };
  if (reports.some((r) => r.publishedAt == null)) return { ok: false, reason: "not_published" };

  const recipients = await reportRecipients(workspaceId, reports);
  const byLp = new Map<string, { recipient: Recipient; reportIds: string[] }>();
  for (const report of reports) {
    for (const recipient of recipients.get(report.id) ?? []) {
      const entry = byLp.get(recipient.lpId) ?? { recipient, reportIds: [] };
      entry.reportIds.push(report.id);
      byLp.set(recipient.lpId, entry);
    }
  }
  if (byLp.size === 0) return { ok: false, reason: "no_recipients" };

  const now = new Date();
  const lpIds = [...byLp.keys()];
  const { batches, skipped } = await db.transaction(async (tx) => {
    // Locks the LPs (in id order), so two sends at once queue each pair once and issue one invite.
    const access = await tx
      .select({ id: lps.id, userId: lps.userId, inviteTokenHash: lps.inviteTokenHash, invitedAt: lps.invitedAt })
      .from(lps)
      .where(and(eq(lps.workspaceId, workspaceId), inArray(lps.id, lpIds)))
      .orderBy(asc(lps.id))
      .for("update");
    const accessByLp = new Map(access.map((a) => [a.id, a]));
    const delivered = opts.resend
      ? []
      : await tx
          .select({ reportId: reportSends.reportId, lpId: reportSends.lpId })
          .from(reportSends)
          .where(and(inArray(reportSends.reportId, ids), inArray(reportSends.lpId, lpIds), inArray(reportSends.status, DELIVERED_STATUSES)));
    const done = new Set(delivered.map((d) => `${d.reportId}:${d.lpId}`));

    const out: ReportEmailPayload[] = [];
    const queuedByReport = new Map<string, number>();
    let skippedLps = 0;
    for (const { recipient, reportIds: forLp } of byLp.values()) {
      const lp = accessByLp.get(recipient.lpId);
      if (!lp) continue;
      const pending = forLp.filter((reportId) => !done.has(`${reportId}:${lp.id}`));
      if (pending.length === 0) {
        skippedLps++;
        continue;
      }
      const portal = portalState(lp, now);
      const invite = portal === "none" || portal === "expired";
      let link = portalUrl();
      if (invite) {
        const { token, hash } = newInviteToken();
        await tx.update(lps).set({ inviteTokenHash: hash, invitedAt: now }).where(eq(lps.id, lp.id));
        link = portalInviteUrl(token);
      }
      const rows = await tx
        .insert(reportSends)
        .values(pending.map((reportId) => ({ reportId, lpId: lp.id, email: recipient.email, status: "queued", sentAt: now })))
        .returning({ id: reportSends.id });
      out.push({ sendIds: rows.map((r) => r.id), link, invite, openInvite: portal === "invited" });
      for (const reportId of pending) queuedByReport.set(reportId, (queuedByReport.get(reportId) ?? 0) + 1);
    }
    for (const [reportId, queued] of queuedByReport) {
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "lp_report.send",
          targetType: "lp_report",
          targetId: reportId,
          meta: { recipients: queued, resend: opts.resend },
        },
        tx,
      );
    }
    return { batches: out, skipped: skippedLps };
  });
  if (batches.length === 0) return { ok: false, reason: "already_sent" };

  for (const batch of batches) {
    try {
      await enqueueJob(REPORT_EMAIL_JOB, batch);
    } catch (error) {
      await markSends(batch.sendIds, { status: "failed", error: "The email couldn’t be queued. Send it again." });
      throw error;
    }
  }
  return { ok: true, recipients: batches.length, invited: batches.filter((b) => b.invite).length, skipped };
}

async function markSends(sendIds: readonly string[], values: { status: "sent" | "failed"; error: string | null; sentAt?: Date }): Promise<void> {
  await getDb().update(reportSends).set(values).where(inArray(reportSends.id, [...sendIds]));
}

/** The `lp.report_email` job: sends one LP their documents and records the outcome on each send. */
export async function deliverReportEmail(payload: Record<string, unknown>): Promise<void> {
  const { sendIds, link, invite, openInvite } = reportEmailPayload.parse(payload);
  const rows = await getDb()
    .select({
      sendId: reportSends.id,
      email: reportSends.email,
      title: lpReports.title,
      period: lpReports.period,
      vehicleName: vehicles.name,
      lpName: lps.name,
      managerName: workspaces.name,
    })
    .from(reportSends)
    .innerJoin(lpReports, eq(lpReports.id, reportSends.reportId))
    .innerJoin(lps, and(eq(lps.id, reportSends.lpId), eq(lps.workspaceId, lpReports.workspaceId)))
    .innerJoin(vehicles, eq(vehicles.id, lpReports.vehicleId))
    .innerJoin(workspaces, eq(workspaces.id, lpReports.workspaceId))
    .where(and(inArray(reportSends.id, sendIds), ne(reportSends.status, "sent")));
  // Reports deleted since, or a retry after the email already went out: nothing left to send.
  const first = rows[0];
  if (!first) return;

  const periods = new Set(rows.map((r) => `${r.vehicleName}|${r.period}`));
  const periodLabel = parsePeriod(first.period)?.label ?? first.period;
  const subject = periods.size === 1 ? `${first.vehicleName}: your ${periodLabel} reports` : `${first.managerName}: new LP reports`;
  const text = [
    `Dear ${first.lpName},`,
    "",
    `${first.managerName} published new documents for you on RoundPath:`,
    "",
    ...rows.map((r) => `- ${r.title}`),
    "",
    invite ? "Open your LP portal invitation to read and download them:" : "Read and download them in your LP portal:",
    link,
    "",
    invite
      ? inviteInstructions(first.email)
      : openInvite
        ? `You haven’t joined the portal yet: first open the invitation emailed to you earlier (it works for ${INVITE_TTL_DAYS} days from when it was sent) and sign in with this email address (${first.email}).`
        : "Sign in with this email address to see them.",
    "",
    "RoundPath keeps the records; it never holds or moves money.",
  ].join("\n");

  const pending = rows.map((r) => r.sendId);
  try {
    await sendEmail({ to: first.email, subject, text });
  } catch (error) {
    await markSends(pending, { status: "failed", error: (error instanceof Error ? error.message : String(error)).slice(0, 500) });
    throw error;
  }
  await markSends(pending, { status: "sent", error: null, sentAt: new Date() });
}
