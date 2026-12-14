"use server";

import { and, eq, inArray } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { evaluationOrders, files } from "@/db/schema";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { getStripe, paymentsReady } from "@/lib/billing/stripe";
import { canUse, canView } from "@/lib/entitlements";
import { enqueueEvaluationDraft } from "@/lib/evaluate/draft-job";
import { getOrder, includedProOrdersThisMonth, type OrderRow } from "@/lib/evaluate/orders";
import { answerSchema, awaitingPayment, beginAnswerSchema, withdrawInputSchema, type WithdrawalTerms } from "@/lib/evaluate/premium";
import { answerOrderQuestions } from "@/lib/evaluate/premium-orders";
import { checkoutForOrder, withdrawPremiumOrder } from "@/lib/evaluate/premium-payment";
import { createShares, revokeShare } from "@/lib/evaluate/shared-reports";
import { PAYMENTS_NOT_READY, PRO_INCLUDED_PER_MONTH } from "@/lib/evaluate/tiers";
import { beginUpload, finishUpload } from "@/lib/files";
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
    if (checkout.status === "closed") return fail("This evaluation doesn’t need a payment.");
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

/**
 * Withdraws a Premium order: cancels it if unpaid, or refunds in full before G1 is signed and
 * half after (see withdrawPremiumOrder). The person who ordered it or a workspace owner.
 */
export async function withdrawOrderAction(
  slug: string,
  orderId: string,
  input: z.input<typeof withdrawInputSchema>,
): Promise<ActionResult<WithdrawalTerms>> {
  try {
    const found = await premiumOrder(slug, orderId);
    if (!found) return fail(NOT_FOUND);
    const { ctx, order } = found;
    const parsed = withdrawInputSchema.safeParse(input);
    if (!parsed.success) return fail("Open the withdrawal again and confirm.");
    if (!hasRole(ctx, "owner") && order.orderedBy !== ctx.user.id) {
      return fail("Only the person who ordered this evaluation or a workspace owner can withdraw it.");
    }
    const outcome = await withdrawPremiumOrder(order, { userId: ctx.user.id, name: ctx.user.name }, parsed.data.expectedRefundCents);
    if (!outcome.ok) return fail(outcome.reason);
    refresh();
    return ok(outcome.terms);
  } catch (error) {
    return toActionError(error);
  }
}

// ---------- answers to reviewer questions ----------

/** Answers and their uploads are only taken while a reviewer question is open. */
async function orderWithQuestions(slug: string, orderId: string) {
  const found = await premiumOrder(slug, orderId);
  return found?.order.state === "questions" ? found : null;
}

const NO_OPEN_QUESTION = "There’s no open question on this evaluation any more.";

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

/**
 * Answers the reviewers' open questions: the answer (text and evidence files) goes into the
 * order thread, every open question is marked answered, the paused clock restarts and the
 * order goes back in review (see answerOrderQuestions). Then the open gate's reviewer is told.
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
    const fileIds = [...new Set(parsed.data.fileIds)];
    if (fileIds.length > 0) {
      const ready = await getDb()
        .select({ id: files.id })
        .from(files)
        .where(
          and(
            inArray(files.id, fileIds),
            eq(files.workspaceId, ctx.workspace.id),
            eq(files.purpose, "order_input"),
            eq(files.status, "ready"),
          ),
        );
      if (ready.length !== fileIds.length) return fail("Some uploads didn’t finish. Remove them and upload again.");
    }
    if (!(await answerOrderQuestions(order, { userId: ctx.user.id }, { body: parsed.data.body, fileIds }))) return fail(NO_OPEN_QUESTION);
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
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
