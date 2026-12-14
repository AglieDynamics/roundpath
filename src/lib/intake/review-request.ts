import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { getDb, type Tx } from "@/db";
import { applications, evaluationOrders, files, orderFiles } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { evaluationViewFor, firstDraftAt, type OrderRow } from "@/lib/evaluate/orders";
import { premiumPriceCents, type GateRow, type ReleasedReview } from "@/lib/evaluate/premium";
import { gateRows, loadReleasedReview, loadThread, type ThreadMessage } from "@/lib/evaluate/premium-orders";
import type { EvaluationView } from "@/lib/evaluate/view";
import { effectivePromise } from "@/lib/review/rules";
import type { ApplicationRow } from "./applications";
import { checkReviewRequest } from "./review-rules";

/**
 * Human reviews investors request on inbound applications: a Premium order of the
 * application's deck in the investor's workspace (source "inbound_application"), paid by the
 * workspace by card. Paying marks the application under review and queues the AI draft
 * (lib/evaluate/premium-payment); from then on it is reviewed like any Premium order, with
 * questions to the workspace's owners, answered on the application page.
 */

/** The application's most recent requested review, paid or not, scoped to the workspace. */
export async function latestReviewOrder(workspaceId: string, applicationId: string, tx?: Tx): Promise<OrderRow | null> {
  const [order] = await (tx ?? getDb())
    .select()
    .from(evaluationOrders)
    .where(
      and(
        eq(evaluationOrders.workspaceId, workspaceId),
        eq(evaluationOrders.applicationId, applicationId),
        eq(evaluationOrders.source, "inbound_application"),
        eq(evaluationOrders.tier, "premium"),
      ),
    )
    .orderBy(desc(evaluationOrders.createdAt))
    .limit(1);
  return order ?? null;
}

export type ReviewOrderStart = { ok: true; order: OrderRow; created: boolean } | { ok: false; reason: string };

const NO_DECK = "There’s no deck on this application to review.";

/**
 * The unpaid review order to send the member to Checkout for: the one already ordered and not
 * paid, or a new one at the Premium price for the application's stage, with the deck as its
 * material. The application row is locked, so two clicks never make two orders. Refused while
 * a review is under way or done, and until the scorecard is ready.
 */
export async function openReviewOrder(workspaceId: string, applicationId: string, userId: string): Promise<ReviewOrderStart> {
  return getDb().transaction(async (tx): Promise<ReviewOrderStart> => {
    const [app] = await tx
      .select()
      .from(applications)
      .where(and(eq(applications.id, applicationId), eq(applications.workspaceId, workspaceId)))
      .for("update")
      .limit(1);
    if (!app) return { ok: false, reason: "This application no longer exists." };
    const [deck] = app.deckFileId
      ? await tx
          .select({ id: files.id })
          .from(files)
          .where(and(eq(files.id, app.deckFileId), eq(files.workspaceId, workspaceId), eq(files.status, "ready")))
          .limit(1)
      : [];
    if (!deck) return { ok: false, reason: NO_DECK };
    const [scorecard] = app.evaluationOrderId
      ? await tx
          .select({ state: evaluationOrders.state })
          .from(evaluationOrders)
          .where(and(eq(evaluationOrders.id, app.evaluationOrderId), eq(evaluationOrders.workspaceId, workspaceId)))
          .limit(1)
      : [];
    const check = checkReviewRequest({
      scoringStatus: app.scoringStatus,
      scorecardState: scorecard?.state ?? null,
      deckReady: true,
      latestReview: await latestReviewOrder(workspaceId, applicationId, tx),
    });
    if (!check.ok) return check;
    if (check.next === "resume") return { ok: true, order: check.order, created: false };

    const priceCents = premiumPriceCents(app.stage);
    const [order] = await tx
      .insert(evaluationOrders)
      .values({
        workspaceId,
        orderedBy: userId,
        source: "inbound_application",
        applicationId: app.id,
        tier: "premium",
        companyName: app.companyName,
        stage: app.stage,
        inputs: null,
        priceCents,
        currency: "EUR",
      })
      .returning();
    if (!order) throw new Error(`Review order insert for application ${app.id} returned no row`);
    await tx.insert(orderFiles).values({ orderId: order.id, fileId: deck.id, role: "deck" });
    await recordAudit(
      {
        workspaceId,
        actorType: "user",
        actorId: userId,
        action: "evaluation_order.create",
        targetType: "evaluation_order",
        targetId: order.id,
        meta: { tier: "premium", source: "inbound_application", applicationId: app.id, priceCents },
      },
      tx,
    );
    return { ok: true, order, created: true };
  });
}

// ---------- what the application page shows ----------

export type ApplicationReview = {
  order: OrderRow;
  gates: GateRow[];
  thread: ThreadMessage[];
  draftedAt: Date | null;
  /** Once released: the signed scorecard and its review record. */
  signed: { view: EvaluationView; review: ReleasedReview } | null;
};

/** The application's latest requested review with everything its section shows, or null when none was requested. */
export async function loadApplicationReview(workspaceId: string, applicationId: string): Promise<ApplicationReview | null> {
  const order = await latestReviewOrder(workspaceId, applicationId);
  if (!order) return null;
  const released = order.releasedAt !== null && (order.state === "released" || order.state === "shared");
  const [gates, thread, draftedAt, view, review] = await Promise.all([
    gateRows(order.id),
    loadThread(order.id, workspaceId),
    firstDraftAt(order.id),
    released ? evaluationViewFor(order.id, { signed: true }) : null,
    released ? loadReleasedReview(order) : null,
  ]);
  return { order, gates, thread, draftedAt, signed: view && review ? { view, review } : null };
}

// ---------- what webhooks say about it ----------

const UNDER_WAY: ReadonlySet<OrderRow["state"]> = new Set(["ordered", "ai_draft", "in_review", "questions"]);

/** The human review of an application, as the application.scored webhook carries it. */
export type ApplicationReviewResource = {
  orderId: string;
  state: OrderRow["state"];
  paidAt: string | null;
  /** The delivery promise with every pause added, while the review runs. */
  promisedAt: string | null;
  releasedAt: string | null;
  /** From the signed scorecard, once released; the score out of 100 as the scorecard shows it. */
  grade: string | null;
  score: number | null;
  recommendation: string | null;
  /** The partner's verdict at G5, once released. */
  verdict: string | null;
};

/** The paid review on the application (`review_order_id`), or null when none was paid for. */
export async function applicationReviewResource(row: ApplicationRow): Promise<ApplicationReviewResource | null> {
  if (!row.reviewOrderId) return null;
  const [order] = await getDb()
    .select()
    .from(evaluationOrders)
    .where(and(eq(evaluationOrders.id, row.reviewOrderId), eq(evaluationOrders.workspaceId, row.workspaceId)))
    .limit(1);
  if (!order) return null;
  const released = order.releasedAt !== null;
  const [view, review] = await Promise.all([
    released ? evaluationViewFor(order.id, { signed: true }) : null,
    released ? loadReleasedReview(order) : null,
  ]);
  const promise = order.paidAt && UNDER_WAY.has(order.state) ? effectivePromise(order, new Date()) : null;
  return {
    orderId: order.id,
    state: order.state,
    paidAt: order.paidAt?.toISOString() ?? null,
    promisedAt: promise?.toISOString() ?? null,
    releasedAt: order.releasedAt?.toISOString() ?? null,
    grade: view?.grade ?? null,
    score: view ? Math.round(view.score) : null,
    recommendation: view?.recommendation ?? null,
    verdict: review?.verdict ?? null,
  };
}
