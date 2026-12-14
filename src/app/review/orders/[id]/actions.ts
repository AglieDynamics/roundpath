"use server";

import { and, count, eq, isNotNull, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb, type Tx } from "@/db";
import { evaluationOrders, files, orderMessages, qualitySamples, reviewGates, scoreOverrides, user, workspaceMembers, workspaces } from "@/db/schema";
import { gateId } from "@/db/schema/enums";
import { fail, ok, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { RECOMMENDATIONS } from "@/lib/evaluate/engine";
import { evaluationViewFor } from "@/lib/evaluate/orders";
import { env } from "@/lib/env";
import { beginUpload, finishUpload, UPLOAD_RULES } from "@/lib/files";
import { orderPagePath } from "@/lib/evaluate/premium";
import { absoluteUrl } from "@/lib/http";
import { enqueueJob } from "@/lib/jobs/queue";
import { authorizeStaff, ReviewRejected, toReviewActionError, type StaffContext } from "@/lib/review/access";
import {
  isInReview,
  isRecommendation,
  isWorkingState,
  nextGate,
  questionEmail,
  SEND_BACK_REASON_MIN_LENGTH,
  sendBackMessage,
} from "@/lib/review/console";
import { hasOpenQuestion, loadGates, lockReviewOrder, type GateRecord, type ReviewOrder } from "@/lib/review/orders";
import { rosterEntry } from "@/lib/review/roster";
import {
  checkAssignment,
  checkOverrideReason,
  checkSign,
  effectivePromise,
  GATE_CHECKLIST,
  GATE_ORDER,
  gateDueAt,
  isSampledRelease,
  openGate,
  pauseClock,
  planSendBack,
} from "@/lib/review/rules";
import type { GateId } from "@/lib/taxonomy";

const RULE = UPLOAD_RULES.order_input;
const NOTES_MAX = 10_000;
const TEXT_MAX = 4_000;

const orderIdSchema = z.uuid();
const gateSchema = z.enum(gateId.enumValues, "That gate was not found. Reload the page.");

function audit(tx: Tx, staff: StaffContext, order: ReviewOrder, action: string, meta: Record<string, unknown>) {
  return recordAudit(
    { workspaceId: order.workspaceId, actorType: "staff", actorId: staff.user.id, action, targetType: "evaluation_order", targetId: order.id, meta },
    tx,
  );
}

async function lockOrder(tx: Tx, staff: StaffContext, orderId: string): Promise<ReviewOrder> {
  const order = await lockReviewOrder(tx, staff, orderId);
  if (!order) throw new ReviewRejected("That order was not found.");
  return order;
}

type OpenGateWork = { tx: Tx; order: ReviewOrder; gates: GateRecord[]; row: GateRecord; now: Date };

/**
 * Runs `work` in a transaction on the order's open gate. It must be `gate` (so a stale page
 * can't act on the wrong one), held by this reviewer, on an order in review. The order row
 * stays locked until the transaction ends, so changes to one order run one at a time.
 */
async function onOpenGate<T>(staff: StaffContext, orderId: string, gate: GateId, work: (ctx: OpenGateWork) => Promise<T>): Promise<T> {
  return getDb().transaction(async (tx) => {
    const order = await lockOrder(tx, staff, orderId);
    if (!isWorkingState(order.state)) {
      throw new ReviewRejected(order.state === "ai_draft" ? "Work starts once a lead assigns G1." : "This order is no longer in review.");
    }
    const gates = await loadGates(order.id, tx);
    if (openGate(gates) !== gate) throw new ReviewRejected(`${gate} isn’t the open gate on this order. Reload the page to see where it is.`);
    const row = gates.find((g) => g.gate === gate);
    if (!row || row.assigneeId !== staff.user.id) throw new ReviewRejected(`Only the reviewer assigned to ${gate} can work on it.`);
    return work({ tx, order, gates, row, now: new Date() });
  });
}

function setGate(tx: Tx, orderId: string, gate: GateId, values: Partial<typeof reviewGates.$inferInsert>) {
  return tx
    .update(reviewGates)
    .set(values)
    .where(and(eq(reviewGates.orderId, orderId), eq(reviewGates.gate, gate)));
}

// ---------- assignment (leads) ----------

const assignSchema = z.object({ gate: gateSchema, userId: z.string().min(1, "Pick a reviewer") });

/**
 * A lead assigns or reassigns a gate to a named reviewer. Assigning G1 on an AI draft starts
 * the review: the order moves to in review and G1 gets its due date.
 */
export async function assignGateAction(orderId: string, input: z.input<typeof assignSchema>): Promise<ActionResult> {
  try {
    const staff = await authorizeStaff({ lead: true });
    const id = orderIdSchema.safeParse(orderId);
    const parsed = assignSchema.safeParse(input);
    if (!id.success) return fail("That order was not found.");
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Pick a reviewer.", zodFieldErrors(parsed.error));
    const { gate, userId } = parsed.data;
    const reviewer = await rosterEntry(userId);
    if (!reviewer) return fail("That person isn’t on the reviewer roster.");

    await getDb().transaction(async (tx) => {
      const order = await lockOrder(tx, staff, id.data);
      if (!isInReview(order.state)) throw new ReviewRejected("Gates can only be assigned while the order is in review.");
      const gates = await loadGates(order.id, tx);
      const current = gates.find((g) => g.gate === gate);
      if (current?.status === "signed") throw new ReviewRejected(`${gate} is signed. Send it back first if it has to be redone by someone else.`);
      const check = checkAssignment({ gate, reviewer, gates });
      if (!check.ok) throw new ReviewRejected(check.reason);

      const now = new Date();
      const startsReview = gate === "G1" && order.state === "ai_draft";
      // From the first assignment on, the order has all six gate rows.
      await tx
        .insert(reviewGates)
        .values(GATE_ORDER.map((g) => ({ orderId: order.id, gate: g })))
        .onConflictDoNothing();
      await setGate(tx, order.id, gate, {
        assigneeId: reviewer.userId,
        ...(startsReview ? { dueAt: gateDueAt("G1", now, effectivePromise(order.clock, now)) } : {}),
      });
      if (startsReview) await tx.update(evaluationOrders).set({ state: "in_review" }).where(eq(evaluationOrders.id, order.id));
      await audit(tx, staff, order, "review.gate_assign", { gate, assigneeId: reviewer.userId, previousAssigneeId: current?.assigneeId ?? null, startedReview: startsReview });
    });
    refresh();
    return ok(null);
  } catch (error) {
    return toReviewActionError(error);
  }
}

// ---------- the open gate's work ----------

const checklistSchema = z.object({ gate: gateSchema, key: z.string().min(1), checked: z.boolean() });

/** Ticks or unticks one check on the reviewer's open gate. */
export async function saveChecklistAction(orderId: string, input: z.input<typeof checklistSchema>): Promise<ActionResult> {
  try {
    const staff = await authorizeStaff();
    const id = orderIdSchema.safeParse(orderId);
    const parsed = checklistSchema.safeParse(input);
    if (!id.success || !parsed.success) return fail("That check couldn’t be saved. Reload the page.");
    const { gate, key, checked } = parsed.data;
    if (!GATE_CHECKLIST[gate].some((item) => item.key === key)) return fail("That check isn’t part of this gate.");

    await onOpenGate(staff, id.data, gate, async ({ tx, order, row }) => {
      await setGate(tx, order.id, gate, { checklist: { ...row.checklist, [key]: checked } });
      await audit(tx, staff, order, "review.gate_check", { gate, key, checked });
    });
    refresh();
    return ok(null);
  } catch (error) {
    return toReviewActionError(error);
  }
}

const notesSchema = z.object({ gate: gateSchema, notes: z.string().max(NOTES_MAX, `Keep notes under ${NOTES_MAX.toLocaleString("en-GB")} characters.`) });

/** Saves the reviewer's working notes on their open gate (called as they type). */
export async function saveNotesAction(orderId: string, input: z.input<typeof notesSchema>): Promise<ActionResult> {
  try {
    const staff = await authorizeStaff();
    const id = orderIdSchema.safeParse(orderId);
    const parsed = notesSchema.safeParse(input);
    if (!id.success) return fail("That order was not found.");
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Those notes couldn’t be saved.");
    const { gate, notes } = parsed.data;

    await onOpenGate(staff, id.data, gate, async ({ tx, order }) => {
      await setGate(tx, order.id, gate, { notes: notes.trim() === "" ? null : notes });
      await audit(tx, staff, order, "review.gate_notes", { gate, length: notes.length });
    });
    refresh();
    return ok(null);
  } catch (error) {
    return toReviewActionError(error);
  }
}

const recommendationSchema = z.object({
  recommendation: z.string().max(TEXT_MAX, `Keep the recommendation under ${TEXT_MAX.toLocaleString("en-GB")} characters.`),
  verdict: z.enum(RECOMMENDATIONS, "Pick one of the verdicts").nullable(),
});

/** G5: the partner's recommendation in their own words and the verdict (saved as they go). */
export async function saveRecommendationAction(orderId: string, input: z.input<typeof recommendationSchema>): Promise<ActionResult> {
  try {
    const staff = await authorizeStaff();
    const id = orderIdSchema.safeParse(orderId);
    const parsed = recommendationSchema.safeParse(input);
    if (!id.success) return fail("That order was not found.");
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "The recommendation couldn’t be saved.");
    const { recommendation, verdict } = parsed.data;

    await onOpenGate(staff, id.data, "G5", async ({ tx, order }) => {
      await setGate(tx, order.id, "G5", { recommendation: recommendation.trim() === "" ? null : recommendation, verdict });
      await audit(tx, staff, order, "review.recommendation_save", { verdict, length: recommendation.trim().length });
    });
    refresh();
    return ok(null);
  } catch (error) {
    return toReviewActionError(error);
  }
}

// ---------- evidence ----------

const beginEvidenceSchema = z.object({
  gate: gateSchema,
  filename: z.string().trim().min(1, "Choose a file").max(200),
  contentType: z.enum(RULE.types, `Use ${RULE.label}.`),
  sizeBytes: z.number().int().positive().max(RULE.maxBytes, `That file is too large. Use ${RULE.label}.`),
});

/** Registers a working file for the reviewer's open gate and returns the URL the browser uploads to. */
export async function beginEvidenceUploadAction(
  orderId: string,
  input: z.input<typeof beginEvidenceSchema>,
): Promise<ActionResult<{ fileId: string; uploadUrl: string }>> {
  try {
    const staff = await authorizeStaff();
    const id = orderIdSchema.safeParse(orderId);
    const parsed = beginEvidenceSchema.safeParse(input);
    if (!id.success) return fail("That order was not found.");
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Choose a different file.", zodFieldErrors(parsed.error));
    const { gate, ...file } = parsed.data;

    const workspaceId = await onOpenGate(staff, id.data, gate, async ({ order }) => order.workspaceId);
    // Kept with the order: stored in the customer's workspace, uploaded by the reviewer.
    const upload = await beginUpload({ workspaceId, userId: staff.user.id, purpose: "order_input", ...file });
    return ok(upload);
  } catch (error) {
    return toReviewActionError(error);
  }
}

const finishEvidenceSchema = z.object({ gate: gateSchema, fileId: z.uuid() });

/** Verifies the uploaded file and files it as evidence on the open gate. */
export async function finishEvidenceUploadAction(orderId: string, input: z.input<typeof finishEvidenceSchema>): Promise<ActionResult> {
  try {
    const staff = await authorizeStaff();
    const id = orderIdSchema.safeParse(orderId);
    const parsed = finishEvidenceSchema.safeParse(input);
    if (!id.success || !parsed.success) return fail("That upload was not found. Try again.");
    const { gate, fileId } = parsed.data;

    await onOpenGate(staff, id.data, gate, async ({ tx, order, row }) => {
      const [pending] = await tx
        .select({ purpose: files.purpose, uploadedBy: files.uploadedBy })
        .from(files)
        .where(and(eq(files.id, fileId), eq(files.workspaceId, order.workspaceId)))
        .limit(1);
      if (pending?.purpose !== "order_input" || pending.uploadedBy !== staff.user.id) throw new ReviewRejected("That upload was not found. Try again.");
      const ready = await finishUpload(order.workspaceId, fileId);
      if (row.evidenceFileIds.includes(fileId)) return;
      await setGate(tx, order.id, gate, { evidenceFileIds: [...row.evidenceFileIds, fileId] });
      await audit(tx, staff, order, "review.gate_evidence", { gate, fileId, filename: ready.filename, sizeBytes: ready.sizeBytes });
    });
    refresh();
    return ok(null);
  } catch (error) {
    return toReviewActionError(error);
  }
}

// ---------- score overrides ----------

const overrideSchema = z.object({
  gate: gateSchema,
  dimension: z.string().min(1, "Pick the sub-score to change"),
  subScore: z.string().min(1, "Pick the sub-score to change"),
  toScore: z.number().int("Scores run from 0 to 5").min(0, "Scores run from 0 to 5").max(5, "Scores run from 0 to 5"),
  reason: z.string().trim().max(TEXT_MAX),
});

/**
 * Changes one AI sub-score. The "from" score is what the draft counts now (read on the
 * server); the reason shows on the released report.
 */
export async function addOverrideAction(orderId: string, input: z.input<typeof overrideSchema>): Promise<ActionResult> {
  try {
    const staff = await authorizeStaff();
    const id = orderIdSchema.safeParse(orderId);
    const parsed = overrideSchema.safeParse(input);
    if (!id.success) return fail("That order was not found.");
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the override.", zodFieldErrors(parsed.error));
    const { gate, dimension, subScore, toScore, reason } = parsed.data;
    const reasonCheck = checkOverrideReason(reason);
    if (!reasonCheck.ok) return fail(reasonCheck.reason, { reason: reasonCheck.reason });

    await onOpenGate(staff, id.data, gate, async ({ tx, order }) => {
      const view = await evaluationViewFor(order.id);
      const sub = view?.detail?.dimensions.find((d) => d.id === dimension)?.subScores.find((s) => s.id === subScore);
      if (!sub) throw new ReviewRejected("That sub-score isn’t in the draft.");
      if (sub.countedScore === toScore) throw new ReviewRejected(`${subScore} already counts ${toScore}/5. Pick a different score.`);
      const [row] = await tx
        .insert(scoreOverrides)
        .values({ orderId: order.id, dimension, subScore, fromScore: sub.countedScore, toScore, reason, byUserId: staff.user.id, gate })
        .returning({ id: scoreOverrides.id });
      await audit(tx, staff, order, "review.score_override", { gate, overrideId: row?.id, dimension, subScore, from: sub.countedScore, to: toScore });
    });
    refresh();
    return ok(null);
  } catch (error) {
    return toReviewActionError(error);
  }
}

// ---------- sign, release and sampling ----------

/** Every tenth Premium release is sampled; releases are counted one at a time. */
async function sampleIfDue(tx: Tx, orderId: string): Promise<boolean> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('review.release_ordinal'))`);
  const [row] = await tx
    .select({ n: count() })
    .from(evaluationOrders)
    .where(and(eq(evaluationOrders.tier, "premium"), isNotNull(evaluationOrders.releasedAt)));
  if (!isSampledRelease(row?.n ?? 0)) return false;
  await tx.insert(qualitySamples).values({ orderId }).onConflictDoNothing();
  return true;
}

/**
 * Signs the reviewer's open gate and starts the next gate's clock. Signing G6 releases the
 * report, decides quality sampling and queues "premium.released", all in the same transaction.
 */
export async function signGateAction(orderId: string, gate: string): Promise<ActionResult<{ released: boolean }>> {
  try {
    const staff = await authorizeStaff();
    const id = orderIdSchema.safeParse(orderId);
    const parsedGate = gateSchema.safeParse(gate);
    if (!id.success || !parsedGate.success) return fail("That gate was not found. Reload the page.");

    const released = await onOpenGate(staff, id.data, parsedGate.data, async ({ tx, order, gates, row, now }) => {
      const check = checkSign({
        gate: row.gate,
        userId: staff.user.id,
        gates,
        checklist: row.checklist,
        hasOpenQuestion: await hasOpenQuestion(order.id, tx),
        recommendation: row.recommendation,
        verdict: isRecommendation(row.verdict) ? row.verdict : null,
      });
      if (!check.ok) throw new ReviewRejected(check.reason);

      await setGate(tx, order.id, row.gate, { status: "signed", signedBy: staff.user.id, signedAt: now });
      await audit(tx, staff, order, "review.gate_sign", { gate: row.gate });
      const next = nextGate(row.gate);
      if (next) {
        await setGate(tx, order.id, next, { dueAt: gateDueAt(next, now, effectivePromise(order.clock, now)) });
        return false;
      }
      await tx.update(evaluationOrders).set({ state: "released", releasedAt: now }).where(eq(evaluationOrders.id, order.id));
      const sampled = await sampleIfDue(tx, order.id);
      const promise = effectivePromise(order.clock, now);
      await audit(tx, staff, order, "evaluation_order.release", { sampled, late: promise !== null && now > promise });
      await enqueueJob("premium.released", { orderId: order.id }, { dedupeKey: `premium.released:${order.id}`, tx });
      return true;
    });
    refresh();
    return ok({ released });
  } catch (error) {
    return toReviewActionError(error);
  }
}

// ---------- send back ----------

const sendBackSchema = z.object({
  from: gateSchema,
  to: gateSchema,
  reason: z
    .string()
    .trim()
    .min(SEND_BACK_REASON_MIN_LENGTH, `Say why in at least ${SEND_BACK_REASON_MIN_LENGTH} characters; whoever ordered the review sees it.`)
    .max(TEXT_MAX),
});

/**
 * Sends the open gate back to the gate that must redo the work. That gate reopens with a new
 * due date and the reason; the gates after it lose their signatures and ticks. The customer
 * (founder, or the investor of an inbound application) sees a note in the order thread.
 */
export async function sendBackAction(orderId: string, input: z.input<typeof sendBackSchema>): Promise<ActionResult> {
  try {
    const staff = await authorizeStaff();
    const id = orderIdSchema.safeParse(orderId);
    const parsed = sendBackSchema.safeParse(input);
    if (!id.success) return fail("That order was not found.");
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the send-back.", zodFieldErrors(parsed.error));
    const { from, to, reason } = parsed.data;

    await onOpenGate(staff, id.data, from, async ({ tx, order, gates, now }) => {
      const plan = planSendBack(gates, from, to);
      if (!plan.ok) throw new ReviewRejected(plan.reason);
      const promise = effectivePromise(order.clock, now);
      for (const reset of plan.resets) {
        const reopened = reset.gate === to;
        await setGate(tx, order.id, reset.gate, {
          status: reset.status,
          signedBy: null,
          signedAt: null,
          checklist: {},
          dueAt: reopened ? gateDueAt(to, now, promise) : null,
          ...(reopened ? { sentBackReason: reason } : {}),
        });
      }
      await tx.insert(orderMessages).values({ orderId: order.id, author: "system", body: sendBackMessage(from, to, reason), gate: to });
      await audit(tx, staff, order, "review.gate_send_back", { from, to, reason, resets: plan.resets.map((r) => r.gate) });
    });
    refresh();
    return ok(null);
  } catch (error) {
    return toReviewActionError(error);
  }
}

// ---------- questions to the customer ----------

const questionSchema = z.object({
  gate: gateSchema,
  question: z.string().trim().min(1, "Write your question").max(TEXT_MAX, `Keep the question under ${TEXT_MAX.toLocaleString("en-GB")} characters.`),
});

/**
 * Asks the customer a question from the open gate: the founder, or for an inbound application
 * the investor who requested the review. The delivery clock pauses and the order waits on them
 * until they answer; the workspace's owners are emailed a link to where they answer (the order
 * page, or the application page).
 */
export async function askFounderAction(orderId: string, input: z.input<typeof questionSchema>): Promise<ActionResult> {
  try {
    const staff = await authorizeStaff();
    const id = orderIdSchema.safeParse(orderId);
    const parsed = questionSchema.safeParse(input);
    if (!id.success) return fail("That order was not found.");
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the question.", zodFieldErrors(parsed.error));
    const { gate, question } = parsed.data;

    const asked = await onOpenGate(staff, id.data, gate, async ({ tx, order, now }) => {
      const [message] = await tx
        .insert(orderMessages)
        .values({ orderId: order.id, author: "reviewer", authorId: staff.user.id, body: question, isQuestion: true, gate })
        .returning({ id: orderMessages.id });
      await tx
        .update(evaluationOrders)
        .set({ state: "questions", ...(pauseClock(order.clock, now) ?? {}) })
        .where(eq(evaluationOrders.id, order.id));
      await audit(tx, staff, order, "review.question_ask", { gate, messageId: message?.id });
      return { messageId: message!.id, order };
    });

    const owners = await getDb()
      .select({ userId: user.id, email: user.email, slug: workspaces.slug })
      .from(workspaceMembers)
      .innerJoin(user, eq(user.id, workspaceMembers.userId))
      .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
      .where(and(eq(workspaceMembers.workspaceId, asked.order.workspaceId), eq(workspaceMembers.role, "owner")));
    for (const owner of owners) {
      const url = absoluteUrl(orderPagePath(owner.slug, asked.order), env.APP_URL);
      const email = questionEmail({ company: asked.order.companyName, gate, question, url, customer: asked.order.customer });
      await enqueueJob("email.send", { to: owner.email, ...email }, { dedupeKey: `review.question:${asked.messageId}:${owner.userId}` });
    }
    refresh();
    return ok(null);
  } catch (error) {
    return toReviewActionError(error);
  }
}
