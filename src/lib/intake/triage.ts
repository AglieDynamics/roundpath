import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { getDb, type Tx } from "@/db";
import { applications, deals } from "@/db/schema";
import { auditAs, type Actor } from "@/lib/api/actor";
import { enqueueHubspotDealSync } from "@/lib/integrations/hubspot/jobs";
import { enqueueJob } from "@/lib/jobs/queue";
import type { DealStage } from "@/lib/taxonomy";
import { emitWebhookEvent } from "@/lib/webhooks/emit";
import { emitDealStageChanged } from "@/lib/webhooks/portfolio-events";
import { applicationAsResource, findApplication } from "./applications";
import { DEAL_STAGE_FOR_STATUS, canMoveTo, dealNotesFromApplication, type ApplicationStatus } from "./triage-rules";

/**
 * Triage decisions on pitch applications, shared by the Applications page and the API. A
 * decision changes the application's status, keeps its deal in the pipeline in step (moving to
 * screening creates the deal), emails the founder when there is a message, sends the
 * application.reviewed and deal.stage_changed webhooks, and queues the deal's HubSpot sync.
 */

export type ReviewInput = {
  to: ApplicationStatus;
  /** Kept on the application when passing; only the investor's team sees it. */
  passReason: string | null;
  /** Emailed to the founder when given. */
  founderMessage: string | null;
};

/** Where the founder's replies go: the member who decided. Null for API calls. */
export type ReplySender = { email: string } | null;

export type ReviewResult =
  | { ok: true; dealId: string | null }
  | { ok: false; reason: "missing" }
  | { ok: false; reason: "not_allowed"; from: ApplicationStatus };

type DealChange = { dealId: string; from: DealStage | null; to: DealStage };
type Decided =
  | { ok: false; result: Exclude<ReviewResult, { ok: true }> }
  | { ok: true; dealId: string | null; previous: ApplicationStatus; deal: DealChange | null };

const SOURCE_FOR_CHANNEL = { form: "pitch_form", api: "api", intro: "roundpath_intro" } as const;

async function endOfColumn(tx: Tx, workspaceId: string, stage: DealStage): Promise<number> {
  const [row] = await tx
    .select({ max: sql<number>`coalesce(max(${deals.position}), 0)::int` })
    .from(deals)
    .where(and(eq(deals.workspaceId, workspaceId), eq(deals.stage, stage)));
  return (row?.max ?? 0) + 1;
}

/** Moves the application's deal to the stage, creating the deal when there is none. */
async function syncDeal(
  tx: Tx,
  app: typeof applications.$inferSelect,
  stage: DealStage,
  passReason: string | null,
  actor: Actor,
): Promise<DealChange | null> {
  const now = new Date();
  const passed = stage === "passed" ? { passReason, passedAt: now } : { passReason: null, passedAt: null };
  const [existing] = app.dealId
    ? await tx
        .select({ id: deals.id, stage: deals.stage })
        .from(deals)
        .where(and(eq(deals.id, app.dealId), eq(deals.workspaceId, app.workspaceId)))
        .for("update")
        .limit(1)
    : [];

  if (existing) {
    if (existing.stage === stage) return null;
    await tx
      .update(deals)
      .set({ stage, position: await endOfColumn(tx, app.workspaceId, stage), stageChangedAt: now, ...passed })
      .where(eq(deals.id, existing.id));
    await auditAs(
      actor,
      { workspaceId: app.workspaceId, action: "deal.stage_change", targetType: "deal", targetId: existing.id, meta: { from: existing.stage, to: stage } },
      tx,
    );
    return { dealId: existing.id, from: existing.stage, to: stage };
  }

  // Passing an application that never reached the pipeline doesn't create a deal for it.
  if (stage === "passed") return null;
  const [created] = await tx
    .insert(deals)
    .values({
      workspaceId: app.workspaceId,
      companyName: app.companyName,
      website: app.website,
      domain: app.domain,
      stage,
      position: await endOfColumn(tx, app.workspaceId, stage),
      companyStage: app.stage,
      sectors: app.sectors,
      country: app.country,
      roundSize: app.roundSize,
      currency: app.currency,
      source: SOURCE_FOR_CHANNEL[app.channel],
      fitScore: app.fitScore,
      applicationId: app.id,
      notes: dealNotesFromApplication(app),
      createdBy: actor.actorType === "user" ? actor.actorId : null,
    })
    .returning({ id: deals.id });
  if (!created) throw new Error("Deal insert returned no row");
  await auditAs(
    actor,
    { workspaceId: app.workspaceId, action: "deal.create", targetType: "deal", targetId: created.id, meta: { source: "application", applicationId: app.id } },
    tx,
  );
  return { dealId: created.id, from: null, to: stage };
}

const SUBJECT: Partial<Record<ApplicationStatus, (investor: string) => string>> = {
  passed: (investor) => `Your application to ${investor}`,
  more_info_requested: (investor) => `${investor}: a few more details`,
};

export async function reviewApplication(
  workspace: { id: string; name: string },
  applicationId: string,
  input: ReviewInput,
  actor: Actor,
  sender: ReplySender,
): Promise<ReviewResult> {
  const outcome = await getDb().transaction(
    async (tx): Promise<Decided> => {
      const [app] = await tx
        .select()
        .from(applications)
        .where(and(eq(applications.id, applicationId), eq(applications.workspaceId, workspace.id)))
        .for("update")
        .limit(1);
      if (!app) return { ok: false, result: { ok: false, reason: "missing" } };
      if (!canMoveTo(app.status, input.to)) {
        return { ok: false, result: { ok: false, reason: "not_allowed", from: app.status } };
      }
      const stage = DEAL_STAGE_FOR_STATUS[input.to];
      const deal = stage ? await syncDeal(tx, app, stage, input.passReason, actor) : null;
      const dealId = deal?.dealId ?? app.dealId;
      await tx
        .update(applications)
        .set({ status: input.to, passReason: input.to === "passed" ? input.passReason : app.passReason, dealId })
        .where(eq(applications.id, app.id));
      await auditAs(
        actor,
        {
          workspaceId: workspace.id,
          action: "application.review",
          targetType: "application",
          targetId: app.id,
          meta: { from: app.status, to: input.to, dealId, emailed: Boolean(input.founderMessage) },
        },
        tx,
      );
      return { ok: true, dealId, previous: app.status, deal };
    },
  );
  if (!outcome.ok) return outcome.result;
  const result: ReviewResult = { ok: true, dealId: outcome.dealId };

  const app = await findApplication(workspace.id, applicationId);
  if (!app) return result;
  if (input.founderMessage) {
    const subject = SUBJECT[input.to]?.(workspace.name) ?? `Update on your application to ${workspace.name}`;
    await enqueueJob("email.send", {
      to: app.founderEmail,
      subject,
      text: input.founderMessage,
      ...(sender ? { replyTo: sender.email } : {}),
    });
  }
  await emitWebhookEvent(workspace.id, "application.reviewed", {
    application: await applicationAsResource(app),
    previousStatus: outcome.previous,
  });
  if (outcome.deal) {
    await emitDealStageChanged(workspace.id, outcome.deal.dealId, outcome.deal.from);
    await enqueueHubspotDealSync(workspace.id, outcome.deal.dealId);
  }
  return result;
}
