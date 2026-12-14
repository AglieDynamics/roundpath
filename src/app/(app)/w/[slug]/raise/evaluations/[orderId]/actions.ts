"use server";

import { and, eq, inArray, isNull } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { evaluationOrders, files, orderMessages, user } from "@/db/schema";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { getStripe, paymentsReady } from "@/lib/billing/stripe";
import { canUse, canView } from "@/lib/entitlements";
import { enqueueEvaluationDraft } from "@/lib/evaluate/draft-job";
import { getOrder, includedProOrdersThisMonth, type OrderRow } from "@/lib/evaluate/orders";
import { awaitingPayment, withdrawalTerms, type WithdrawalTerms } from "@/lib/evaluate/premium";
import { emailOrderTeam, gateRows, isG1Signed } from "@/lib/evaluate/premium-orders";
import { checkoutForOrder, closeCheckout, enqueueOrderRefund } from "@/lib/evaluate/premium-payment";
import { createShares, revokeShare } from "@/lib/evaluate/shared-reports";
import { PAYMENTS_NOT_READY, PRO_INCLUDED_PER_MONTH } from "@/lib/evaluate/tiers";
import { env } from "@/lib/env";
import { beginUpload, finishUpload, UPLOAD_RULES } from "@/lib/files";
import { moneyExact } from "@/lib/format";
import { absoluteUrl } from "@/lib/http";
import { enqueueJob } from "@/lib/jobs/queue";
import { canWithdraw, gateName, openGate, resumeClock } from "@/lib/review/rules";
import { authorizeWorkspace, hasRole, type WorkspaceContext } from "@/lib/session";

/**
 * Runs the AI draft again for a failed Snapshot or Pro order, with the same files and
 * figures. A Pro retry needs the plan and this month's allowance, like a new order.
 */
export async function retryDraftAction(slug: string, orderId: string): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug);
    const id = z.uuid().safeParse(orderId);
    if (!id.success) return fail("That evaluation was not found.");
    if (ctx.workspace.kind !== "founder") return fail("Evaluations are ordered from a founder workspace.");
    if (ctx.access.mode === "read_only") return fail("This workspace is read-only after the plan ended. Choose a plan in Billing to try again.");
    const workspaceId = ctx.workspace.id;

    const order = await getOrder(workspaceId, id.data);
    if (!order) return fail("That evaluation was not found.");
    if (order.state !== "failed") return fail("Only a failed evaluation can be tried again.");
    if (order.tier === "premium") return fail("Premium orders are retried by the RoundPath review team. Contact support.");
    if (order.tier === "pro") {
      if (!canUse(ctx.access, "evaluate_pro_monthly")) return fail("Pro evaluations need Founder Pro. Choose a plan in Billing.");
      if (order.includedInPlan && (await includedProOrdersThisMonth(workspaceId, new Date())) >= PRO_INCLUDED_PER_MONTH) {
        return fail("This month’s Pro evaluation is already used. Order a Snapshot, or try again next month.");
      }
    }

    const retried = await getDb().transaction(async (tx) => {
      const [row] = await tx
        .update(evaluationOrders)
        .set({ state: "ordered", failureReason: null })
        .where(and(eq(evaluationOrders.id, order.id), eq(evaluationOrders.workspaceId, workspaceId), eq(evaluationOrders.state, "failed")))
        .returning({ id: evaluationOrders.id });
      if (!row) return false;
      await recordAudit(
        { workspaceId, actorType: "user", actorId: ctx.user.id, action: "evaluation_order.retry", targetType: "evaluation_order", targetId: order.id },
        tx,
      );
      return true;
    });
    if (!retried) return fail("This evaluation already restarted.");

    await enqueueEvaluationDraft(order.id);
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

// ---------- Premium ----------

const NOT_FOUND = "That evaluation was not found.";
const orderIdSchema = z.uuid();

/**
 * A member of the founder workspace acting on one of its Premium orders. Premium is paid
 * per order outside the plan, so a read-only workspace can still answer, withdraw or share.
 */
async function premiumOrder(slug: string, orderId: string): Promise<{ ctx: WorkspaceContext; order: OrderRow } | null> {
  const ctx = await authorizeWorkspace(slug);
  const id = orderIdSchema.safeParse(orderId);
  if (ctx.workspace.kind !== "founder" || !id.success) return null;
  const order = await getOrder(ctx.workspace.id, id.data);
  return order?.tier === "premium" ? { ctx, order } : null;
}

/** Opens Stripe Checkout for an unpaid Premium order: its open session, or a new one. */
export async function payOrderAction(slug: string, orderId: string): Promise<ActionResult<{ url: string }>> {
  try {
    const found = await premiumOrder(slug, orderId);
    if (!found) return fail(NOT_FOUND);
    const { ctx, order } = found;
    if (!awaitingPayment(order)) return fail("This evaluation doesn’t need a payment.");
    const stripe = getStripe();
    if (!stripe || !paymentsReady()) return fail(PAYMENTS_NOT_READY);
    const checkout = await checkoutForOrder(stripe, { order, workspace: ctx.workspace, email: ctx.user.email });
    if (checkout.status === "paid") return fail("Your payment went through. We’re confirming it with the bank; this page updates in a moment.");
    await recordAudit({
      workspaceId: ctx.workspace.id,
      actorType: "user",
      actorId: ctx.user.id,
      action: "evaluation_order.checkout_start",
      targetType: "evaluation_order",
      targetId: order.id,
    });
    return ok({ url: checkout.url });
  } catch (error) {
    return toActionError(error);
  }
}

const withdrawSchema = z.object({ expectedRefundCents: z.number().int().nonnegative() });

const REFUND_REASON = {
  full: "Withdrawn before G1 was signed; refunded in full.",
  half: "Withdrawn after G1 was signed; half the price refunded.",
} as const;

/**
 * Withdraws a Premium order: cancels it if unpaid (closing its Checkout session first), or
 * refunds in full before G1 is signed and half after. The founder confirmed a refund amount;
 * if a gate was signed since, nothing changes and they confirm the new amount. The order's
 * clock stops; the refund itself runs as a job, queued in the same transaction, so Stripe
 * errors are retried and the refund can't be lost.
 */
export async function withdrawOrderAction(
  slug: string,
  orderId: string,
  input: z.input<typeof withdrawSchema>,
): Promise<ActionResult<WithdrawalTerms>> {
  try {
    const found = await premiumOrder(slug, orderId);
    if (!found) return fail(NOT_FOUND);
    const { ctx, order } = found;
    const parsed = withdrawSchema.safeParse(input);
    if (!parsed.success) return fail("Open the withdrawal again and confirm.");
    if (!hasRole(ctx, "owner") && order.orderedBy !== ctx.user.id) {
      return fail("Only the person who ordered this evaluation or a workspace owner can withdraw it.");
    }
    if (!canWithdraw(order.state)) return fail("This evaluation can’t be withdrawn any more.");

    const stripe = getStripe();
    if (order.paidAt === null && order.stripeCheckoutSessionId && stripe) {
      if (!(await closeCheckout(stripe, order.stripeCheckoutSessionId))) {
        return fail("Your payment just went through. Refresh the page, then withdraw for a full refund.");
      }
    }
    if (order.paidAt !== null && !stripe) return fail("Refunds can’t be issued right now. Try again later or contact support.");

    const workspaceId = ctx.workspace.id;
    const result = await getDb().transaction(async (tx): Promise<{ refused: string } | { terms: WithdrawalTerms }> => {
      const [current] = await tx
        .select()
        .from(evaluationOrders)
        .where(and(eq(evaluationOrders.id, order.id), eq(evaluationOrders.workspaceId, workspaceId)))
        .for("update");
      if (!current || !canWithdraw(current.state)) return { refused: "This evaluation can’t be withdrawn any more." };
      const g1Signed = isG1Signed(await gateRows(current.id, tx));
      const terms = withdrawalTerms(current, g1Signed);
      const refundCents = terms.kind === "refund" ? terms.refundCents : 0;
      if (refundCents !== parsed.data.expectedRefundCents) {
        return { refused: `The refund changed while you were deciding: it is now ${moneyExact(refundCents / 100, current.currency)}. Check it and confirm again.` };
      }
      const now = new Date();
      await tx
        .update(evaluationOrders)
        .set({
          state: "withdrawn",
          withdrawnAt: now,
          refundCents,
          refundReason: terms.kind === "refund" ? REFUND_REASON[terms.share] : null,
          ...resumeClock(current, now),
        })
        .where(eq(evaluationOrders.id, current.id));
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "evaluation_order.withdraw",
          targetType: "evaluation_order",
          targetId: current.id,
          meta: { paid: current.paidAt !== null, g1Signed, refundCents, fromState: current.state },
        },
        tx,
      );
      if (terms.kind === "refund") await enqueueOrderRefund(current.id, tx);
      return { terms };
    });
    if ("refused" in result) return fail(result.refused);

    const { terms } = result;
    await emailOrderTeam(order, {
      subject: terms.kind === "refund" ? `Premium evaluation of ${order.companyName} withdrawn` : `Premium order for ${order.companyName} cancelled`,
      lines:
        terms.kind === "refund"
          ? [
              `${ctx.user.name} withdrew the Premium evaluation of ${order.companyName}. The review has stopped.`,
              `We’re refunding ${moneyExact(terms.refundCents / 100, order.currency)}${terms.share === "half" ? ", half the price, as G1 was already signed" : ", the full price"}, plus any VAT on it, to the card that paid. It arrives in 5 to 10 business days.`,
            ]
          : [`${ctx.user.name} cancelled the Premium order for ${order.companyName} before it was paid. Nothing was charged.`],
      dedupeKey: `premium.withdrawn:${order.id}`,
    });
    refresh();
    return ok(terms);
  } catch (error) {
    return toActionError(error);
  }
}

// ---------- answers to reviewer questions ----------

const RULE = UPLOAD_RULES.order_input;
const ANSWER_MAX = 5000;
const MAX_ANSWER_FILES = 10;

/** Answers and their uploads are only taken while a reviewer question is open. */
async function orderWithQuestions(slug: string, orderId: string) {
  const found = await premiumOrder(slug, orderId);
  return found?.order.state === "questions" ? found : null;
}

const NO_OPEN_QUESTION = "There’s no open question on this evaluation any more.";

const beginAnswerSchema = z.object({
  filename: z.string().trim().min(1, "Choose a file").max(200),
  contentType: z.enum(RULE.types, `Use ${RULE.label}.`),
  sizeBytes: z.number().int().positive().max(RULE.maxBytes, `That file is too large. Use ${RULE.label}.`),
});

/** Registers a pending evidence file for an answer and returns the presigned URL to upload it to. */
export async function beginAnswerUploadAction(
  slug: string,
  orderId: string,
  input: z.input<typeof beginAnswerSchema>,
): Promise<ActionResult<{ fileId: string; uploadUrl: string }>> {
  try {
    const found = await orderWithQuestions(slug, orderId);
    if (!found) return fail(NO_OPEN_QUESTION);
    const parsed = beginAnswerSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Choose a different file.");
    const { ctx } = found;
    return ok(await beginUpload({ workspaceId: ctx.workspace.id, userId: ctx.user.id, purpose: "order_input", ...parsed.data }));
  } catch (error) {
    return toActionError(error);
  }
}

/** Verifies an uploaded evidence file (size and signature). */
export async function finishAnswerUploadAction(slug: string, orderId: string, fileId: string): Promise<ActionResult<{ fileId: string }>> {
  try {
    const found = await orderWithQuestions(slug, orderId);
    if (!found) return fail(NO_OPEN_QUESTION);
    const id = z.uuid().safeParse(fileId);
    if (!id.success) return fail("That upload was not found. Try again.");
    const workspaceId = found.ctx.workspace.id;
    const [pending] = await getDb()
      .select({ purpose: files.purpose })
      .from(files)
      .where(and(eq(files.id, id.data), eq(files.workspaceId, workspaceId)))
      .limit(1);
    if (pending?.purpose !== "order_input") return fail("That upload was not found. Try again.");
    const ready = await finishUpload(workspaceId, id.data);
    return ok({ fileId: ready.id });
  } catch (error) {
    return toActionError(error);
  }
}

const answerSchema = z
  .object({
    body: z.string().trim().max(ANSWER_MAX, `Keep the answer under ${ANSWER_MAX.toLocaleString("en-GB")} characters`),
    fileIds: z.array(z.uuid()).max(MAX_ANSWER_FILES, `Attach up to ${MAX_ANSWER_FILES} files`),
  })
  .refine((a) => a.body.length > 0 || a.fileIds.length > 0, { message: "Write an answer or attach a file", path: ["body"] });

/**
 * Answers the reviewers' open questions: the answer (text and evidence files) goes into the
 * order thread, every open question is marked answered, the paused clock restarts and the
 * order goes back in review, all in one transaction. Then the open gate's reviewer is told.
 */
export async function answerQuestionsAction(
  slug: string,
  orderId: string,
  input: z.input<typeof answerSchema>,
): Promise<ActionResult> {
  try {
    const found = await premiumOrder(slug, orderId);
    if (!found) return fail(NOT_FOUND);
    const parsed = answerSchema.safeParse(input);
    if (!parsed.success) return fail("Check your answer.", zodFieldErrors(parsed.error));
    const { ctx, order } = found;
    const workspaceId = ctx.workspace.id;
    const fileIds = [...new Set(parsed.data.fileIds)];
    if (fileIds.length > 0) {
      const ready = await getDb()
        .select({ id: files.id })
        .from(files)
        .where(and(inArray(files.id, fileIds), eq(files.workspaceId, workspaceId), eq(files.purpose, "order_input"), eq(files.status, "ready")));
      if (ready.length !== fileIds.length) return fail("Some uploads didn’t finish. Remove them and upload again.");
    }

    const answered = await getDb().transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(evaluationOrders)
        .where(and(eq(evaluationOrders.id, order.id), eq(evaluationOrders.workspaceId, workspaceId)))
        .for("update");
      if (current?.state !== "questions") return null;
      const now = new Date();
      const [message] = await tx
        .insert(orderMessages)
        .values({ orderId: current.id, author: "founder", authorId: ctx.user.id, body: parsed.data.body, fileIds, createdAt: now })
        .returning({ id: orderMessages.id });
      const questions = await tx
        .update(orderMessages)
        .set({ answeredAt: now })
        .where(and(eq(orderMessages.orderId, current.id), eq(orderMessages.isQuestion, true), isNull(orderMessages.answeredAt)))
        .returning({ id: orderMessages.id });
      await tx
        .update(evaluationOrders)
        .set({ state: "in_review", ...resumeClock(current, now) })
        .where(eq(evaluationOrders.id, current.id));
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "evaluation_order.answer",
          targetType: "evaluation_order",
          targetId: current.id,
          meta: { messageId: message!.id, questionsAnswered: questions.length, files: fileIds.length },
        },
        tx,
      );
      return { messageId: message!.id };
    });
    if (!answered) return fail(NO_OPEN_QUESTION);

    await notifyOpenGateReviewer(order, answered.messageId);
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

/** Tells the reviewer holding the open gate that the founder answered and the clock runs again. */
async function notifyOpenGateReviewer(order: OrderRow, messageId: string): Promise<void> {
  const gates = await gateRows(order.id);
  const open = openGate(gates);
  const assigneeId = gates.find((g) => g.gate === open)?.assigneeId;
  if (!open || !assigneeId) return;
  const [reviewer] = await getDb().select({ email: user.email }).from(user).where(eq(user.id, assigneeId)).limit(1);
  if (!reviewer) return;
  await enqueueJob(
    "email.send",
    {
      to: reviewer.email,
      subject: `${order.companyName}: the founder answered`,
      text: [
        `The founder answered the open questions on the Premium evaluation of ${order.companyName}, where you hold ${open} ${gateName(open)}.`,
        "The delivery clock is running again.",
        "",
        absoluteUrl(`/review/orders/${order.id}`, env.APP_URL),
      ].join("\n"),
    },
    { dedupeKey: `premium.answer:${messageId}` },
  );
}

// ---------- sharing ----------

const LABEL_MAX = 120;
const MAX_SHARE_INVESTORS = 50;

const shareSchema = z
  .object({
    investorIds: z.array(z.uuid()).max(MAX_SHARE_INVESTORS, `Choose up to ${MAX_SHARE_INVESTORS} investors at a time`),
    label: z
      .string()
      .trim()
      .max(LABEL_MAX, `Use ${LABEL_MAX} characters or fewer`)
      .transform((v) => (v === "" ? null : v)),
  })
  .refine((s) => s.investorIds.length > 0 || s.label !== null, { message: "Choose an investor or name who gets the link", path: ["label"] });

/** Makes a tracked link to the released report for each chosen investor (and the named recipient). */
export async function shareReportAction(
  slug: string,
  orderId: string,
  input: z.input<typeof shareSchema>,
): Promise<ActionResult<{ created: number; alreadyShared: number }>> {
  try {
    const found = await premiumOrder(slug, orderId);
    if (!found) return fail(NOT_FOUND);
    const parsed = shareSchema.safeParse(input);
    if (!parsed.success) return fail("Check who gets the report.", zodFieldErrors(parsed.error));
    const { ctx, order } = found;
    if (parsed.data.investorIds.length > 0 && !canView(ctx.access, "raise_crm")) {
      return fail("Your raise board isn’t on your plan. Name who gets the link instead.");
    }
    const result = await createShares({ order, userId: ctx.user.id, investorIds: parsed.data.investorIds, label: parsed.data.label });
    if ("error" in result) {
      return fail(result.error === "unknown_investor" ? "One of those investors isn’t on your raise board any more." : "Only a released report can be shared.");
    }
    refresh();
    return ok(result);
  } catch (error) {
    return toActionError(error);
  }
}

/** Turns off a shared report link. The investor sees a generic "link doesn't work" page after this. */
export async function revokeShareAction(slug: string, shareId: string): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug);
    const id = z.uuid().safeParse(shareId);
    if (!id.success || ctx.workspace.kind !== "founder") return fail("That link was not found.");
    if (!(await revokeShare(ctx.workspace.id, id.data, ctx.user.id))) return fail("That link is already turned off.");
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}
