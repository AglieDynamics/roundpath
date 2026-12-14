import "server-only";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { applications, evaluationOrders, files, orderFiles } from "@/db/schema";
import { auditAs, type Actor } from "@/lib/api/actor";
import { enqueueEvaluationDraft } from "@/lib/evaluate/draft-job";
import { enqueueJob } from "@/lib/jobs/queue";
import { emitWebhookEvent } from "@/lib/webhooks/emit";
import { applicationAsResource, findApplication } from "./applications";
import { getCountryData } from "./countries";
import { scoreApplicationFit, type FitEvidence } from "./fit-score";
import { shareScorecardWithFounder } from "./founder-scorecard";
import { loadPitchForm } from "./forms";
import { applicationReviewResource } from "./review-request";
import { loadThesisForIntake } from "./thesis";

/**
 * Scoring for pitch applications. The "intake.score" job computes the fit score against the
 * thesis, then orders an Evaluate Pro scorecard of the deck from the Evaluate pipeline (an
 * evaluation order plus an "evaluation.draft" job). When the draft finishes, the Evaluate
 * draft job calls afterEvaluationDraft, which marks the application scored or failed and,
 * when the founder was told at submission they'd get it, shares the scorecard with them.
 */

export const SCORE_JOB = "intake.score";

export async function enqueueScoring(applicationId: string): Promise<void> {
  await enqueueJob(SCORE_JOB, { applicationId }, { dedupeKey: `${SCORE_JOB}:${applicationId}` });
}

/**
 * The application.scored webhook: sent when the scorecard is ready (or failed) and again when
 * a human review the investor requested is released. `review` is that review's state, null
 * when none was paid for.
 */
export async function emitApplicationScored(workspaceId: string, applicationId: string): Promise<void> {
  const row = await findApplication(workspaceId, applicationId);
  if (!row) return;
  const [application, review] = await Promise.all([applicationAsResource(row), applicationReviewResource(row)]);
  await emitWebhookEvent(workspaceId, "application.scored", { application, review });
}

/** What the submission checks verified, as evidence for the fit score (Matching Engine layer 3). */
async function evidenceFor(app: typeof applications.$inferSelect): Promise<FitEvidence> {
  const [deck] = app.deckFileId
    ? await getDb()
        .select({ status: files.status })
        .from(files)
        .where(and(eq(files.id, app.deckFileId), eq(files.workspaceId, app.workspaceId)))
        .limit(1)
    : [];
  const form = await loadPitchForm(app.workspaceId);
  const optional = (form?.questions ?? []).filter((q) => !q.required);
  const domainCheck = app.validation.find((c) => c.check === "domain_resolves");
  return {
    deckVerified: deck?.status === "ready",
    // A stored failed domain check means DNS didn't answer: a missing domain never gets this far.
    domainResolves: domainCheck?.ok ? true : null,
    emailOnDomain: app.validation.some((c) => c.check === "email_domain" && c.ok),
    optionalQuestions: optional.length,
    optionalAnswered: optional.filter((q) => (app.answers[q.id] ?? "").trim() !== "").length,
  };
}

/**
 * Scores one application. With a verified deck it orders the scorecard (once: an order that
 * hasn't failed is never duplicated); without one (sandbox samples) the fit score is the score.
 */
export async function scoreApplication(applicationId: string): Promise<void> {
  const db = getDb();
  const [app] = await db.select().from(applications).where(eq(applications.id, applicationId)).limit(1);
  if (!app) return;

  const [thesis, { countryRegion }, evidence] = await Promise.all([
    loadThesisForIntake(app.workspaceId),
    getCountryData(),
    evidenceFor(app),
  ]);
  const breakdown = scoreApplicationFit(thesis, app, evidence, countryRegion);
  const fit = { fitScore: breakdown.score, fitBreakdown: breakdown };

  if (!app.deckFileId || !evidence.deckVerified) {
    await db
      .update(applications)
      .set({ ...fit, scoringStatus: "scored", scoringError: null, scoredAt: new Date() })
      .where(eq(applications.id, app.id));
    await emitApplicationScored(app.workspaceId, app.id);
    return;
  }

  if (app.evaluationOrderId) {
    const [order] = await db
      .select({ state: evaluationOrders.state })
      .from(evaluationOrders)
      .where(eq(evaluationOrders.id, app.evaluationOrderId))
      .limit(1);
    if (order && order.state !== "failed") {
      await db.update(applications).set(fit).where(eq(applications.id, app.id));
      return;
    }
  }

  const deckFileId = app.deckFileId;
  const orderId = await db.transaction(async (tx) => {
    const [order] = await tx
      .insert(evaluationOrders)
      .values({
        workspaceId: app.workspaceId,
        source: "inbound_application",
        applicationId: app.id,
        tier: "pro",
        companyName: app.companyName,
        stage: app.stage,
        inputs: null,
        priceCents: 0,
      })
      .returning({ id: evaluationOrders.id });
    if (!order) throw new Error("Evaluation order insert returned no row");
    await tx.insert(orderFiles).values({ orderId: order.id, fileId: deckFileId, role: "deck" });
    await tx
      .update(applications)
      .set({ ...fit, evaluationOrderId: order.id, scoringStatus: "scoring", scoringError: null, scoredAt: null })
      .where(eq(applications.id, app.id));
    return order.id;
  });
  await enqueueEvaluationDraft(orderId);
}

/**
 * Called by the Evaluate pipeline after each evaluation draft. For an order that is an
 * application's scorecard (its current one, not a human review the investor requested),
 * marks the application scored, or failed with the order's reason, sends the
 * application.scored webhook and, once scored, shares the scorecard with the founder when they
 * were told they'd get it. Safe to call again, and after a rescore: the founder gets one link
 * and one email per application.
 */
export async function afterEvaluationDraft(orderId: string): Promise<void> {
  const db = getDb();
  const [order] = await db.select().from(evaluationOrders).where(eq(evaluationOrders.id, orderId)).limit(1);
  if (!order?.applicationId || order.state === "ordered") return;

  const failed = order.state === "failed" || order.state === "withdrawn";
  const [updated] = await db
    .update(applications)
    .set({
      scoringStatus: failed ? "failed" : "scored",
      scoringError: failed ? (order.failureReason ?? "The deck couldn’t be scored.") : null,
      scoredAt: new Date(),
    })
    .where(
      and(
        eq(applications.id, order.applicationId),
        eq(applications.workspaceId, order.workspaceId),
        eq(applications.evaluationOrderId, order.id),
      ),
    )
    .returning();
  if (!updated) return;
  await emitApplicationScored(order.workspaceId, updated.id);
  if (!failed) await shareScorecardWithFounder(updated, order);
}

export type RescoreResult = "queued" | "busy" | "missing";

/** Scores an application again with a new scorecard order. Not while scoring is still running. */
export async function rescoreApplication(workspaceId: string, applicationId: string, actor: Actor): Promise<RescoreResult> {
  const result = await getDb().transaction(async (tx): Promise<RescoreResult> => {
    const [app] = await tx
      .select({ scoringStatus: applications.scoringStatus })
      .from(applications)
      .where(and(eq(applications.id, applicationId), eq(applications.workspaceId, workspaceId)))
      .for("update")
      .limit(1);
    if (!app) return "missing";
    if (app.scoringStatus === "pending" || app.scoringStatus === "scoring") return "busy";
    await tx
      .update(applications)
      .set({ scoringStatus: "pending", scoringError: null, evaluationOrderId: null, scoredAt: null })
      .where(eq(applications.id, applicationId));
    await auditAs(actor, { workspaceId, action: "application.rescore", targetType: "application", targetId: applicationId }, tx);
    return "queued";
  });
  if (result === "queued") await enqueueScoring(applicationId);
  return result;
}
