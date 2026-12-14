import "server-only";
import { and, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import { getDb, type Db, type Tx } from "@/db";
import { applications, evaluationOrders, sharedReports, workspaces } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import type { OrderRow } from "@/lib/evaluate/orders";
import { shareWithRecipient, viewStats, type ShareSummary } from "@/lib/evaluate/shared-reports";
import { env } from "@/lib/env";
import { absoluteUrl } from "@/lib/http";
import { enqueueJob } from "@/lib/jobs/queue";
import type { ApplicationRow } from "./applications";

/**
 * Founders who were told, when they applied through a pitch form, that they'd receive their
 * deck scorecard (the form's setting then, kept on the application as `scorecardToFounder`)
 * get it: once the Pro scorecard is ready, a shared report link is made in the investor's
 * workspace (labelled with the founder's email) and emailed to the founder. One link and one
 * email per application: a rescore sends nothing while the founder's link is live, and the
 * investor can turn the link off, which also stops any later one. The link shows the
 * scorecard alone, labelled as AI only: never the fit score, notes or triage status.
 */

/** Links to the founder: labelled with their email, outside the raise board. */
function founderLinks(application: Pick<ApplicationRow, "workspaceId" | "founderEmail">) {
  return and(
    eq(sharedReports.workspaceId, application.workspaceId),
    eq(sharedReports.recipientLabel, application.founderEmail),
    isNull(sharedReports.raiseInvestorId),
  );
}

/** The application's orders (its scorecards, one per scoring run), as a subquery. */
function ordersOf(db: Db | Tx, application: Pick<ApplicationRow, "id" | "workspaceId">) {
  return db
    .select({ id: evaluationOrders.id })
    .from(evaluationOrders)
    .where(and(eq(evaluationOrders.workspaceId, application.workspaceId), eq(evaluationOrders.applicationId, application.id)));
}

/**
 * Locks the application, then says whether the founder may get a new link to the scorecard of
 * `orderId`: they were told they would, and no link to an earlier scorecard of theirs is live.
 */
async function founderMayGetLink(tx: Tx, application: ApplicationRow, orderId: string): Promise<boolean> {
  const [current] = await tx
    .select({ scorecardToFounder: applications.scorecardToFounder })
    .from(applications)
    .where(and(eq(applications.id, application.id), eq(applications.workspaceId, application.workspaceId)))
    .for("update");
  if (!current?.scorecardToFounder) return false;
  const [earlier] = await tx
    .select({ id: sharedReports.id })
    .from(sharedReports)
    .where(
      and(
        founderLinks(application),
        inArray(sharedReports.orderId, ordersOf(tx, application)),
        ne(sharedReports.orderId, orderId),
        isNull(sharedReports.revokedAt),
      ),
    )
    .limit(1);
  return !earlier;
}

/** Sends the founder their scorecard when they were told they'd get it and have no live link yet. */
export async function shareScorecardWithFounder(application: ApplicationRow, order: OrderRow): Promise<void> {
  if (!application.scorecardToFounder) return;
  const [investor] = await getDb()
    .select({ name: workspaces.name })
    .from(workspaces)
    .where(eq(workspaces.id, application.workspaceId))
    .limit(1);
  if (!investor) return;

  await shareWithRecipient(order, {
    recipientLabel: application.founderEmail,
    mayCreate: (tx) => founderMayGetLink(tx, application, order.id),
    onCreated: async (tx, share) => {
      const text = [
        `Hi ${application.founderName},`,
        "",
        `${investor.name} shares the scorecard RoundPath made of the deck you sent with your application for ${application.companyName}.`,
        "Claude read the deck and scored it against the RoundPath rubric. No RoundPath reviewer has checked it, so read it as an AI opinion on your material.",
        "",
        "Open your scorecard:",
        absoluteUrl(`/r/${share.slug}`, env.APP_URL),
        "",
        `The link is private to you. ${investor.name} decides on your application separately and replies by email.`,
      ].join("\n");
      await enqueueJob(
        "email.send",
        { to: application.founderEmail, subject: `Your deck scorecard from ${investor.name}`, text },
        { dedupeKey: `intake.founder_scorecard:${share.id}`, tx },
      );
    },
  });
}

export type FounderLink = Omit<ShareSummary, "recipientLabel" | "raiseInvestorId"> & { orderId: string };

/** The founder's newest scorecard link on the application, live or turned off, with its views; null when none was made. */
export async function founderScorecardLink(application: ApplicationRow): Promise<FounderLink | null> {
  const db = getDb();
  const [newest] = await db
    .select({
      id: sharedReports.id,
      orderId: sharedReports.orderId,
      slug: sharedReports.slug,
      createdAt: sharedReports.createdAt,
      revokedAt: sharedReports.revokedAt,
    })
    .from(sharedReports)
    .where(and(founderLinks(application), inArray(sharedReports.orderId, ordersOf(db, application))))
    .orderBy(desc(sharedReports.createdAt))
    .limit(1);
  if (!newest) return null;
  const stats = (await viewStats([newest.id])).get(newest.id);
  return { ...newest, views: stats?.views ?? 0, lastViewedAt: stats?.lastViewedAt ?? null };
}

/**
 * Turns the founder's scorecard links on the application off for good and stops any later one
 * (a rescore sends none), audited per link. False when no link was live.
 */
export async function turnOffFounderScorecard(workspaceId: string, applicationId: string, userId: string): Promise<boolean> {
  return getDb().transaction(async (tx) => {
    const [application] = await tx
      .select({ id: applications.id, workspaceId: applications.workspaceId, founderEmail: applications.founderEmail })
      .from(applications)
      .where(and(eq(applications.id, applicationId), eq(applications.workspaceId, workspaceId)))
      .for("update");
    if (!application) return false;
    await tx.update(applications).set({ scorecardToFounder: false }).where(eq(applications.id, application.id));
    const revoked = await tx
      .update(sharedReports)
      .set({ revokedAt: new Date() })
      .where(and(founderLinks(application), inArray(sharedReports.orderId, ordersOf(tx, application)), isNull(sharedReports.revokedAt)))
      .returning({ id: sharedReports.id, orderId: sharedReports.orderId });
    for (const share of revoked) {
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: userId,
          action: "shared_report.revoke",
          targetType: "shared_report",
          targetId: share.id,
          meta: { orderId: share.orderId, applicationId: application.id, recipient: "founder" },
        },
        tx,
      );
    }
    return revoked.length > 0;
  });
}
