"use server";

import { and, eq, inArray } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { files } from "@/db/schema";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { getStripe, paymentsReady } from "@/lib/billing/stripe";
import { canView } from "@/lib/entitlements";
import type { OrderRow } from "@/lib/evaluate/orders";
import type { WithdrawalTerms } from "@/lib/evaluate/premium";
import { ANSWER_MAX, answerOrderQuestions, MAX_ANSWER_FILES } from "@/lib/evaluate/premium-orders";
import { checkoutForOrder, withdrawPremiumOrder } from "@/lib/evaluate/premium-payment";
import { REVIEW_PAYMENTS_NOT_READY } from "@/lib/evaluate/tiers";
import { beginUpload, finishUpload, UPLOAD_RULES } from "@/lib/files";
import { latestReviewOrder, openReviewOrder } from "@/lib/intake/review-request";
import { authorizeWorkspace, hasRole, type WorkspaceContext } from "@/lib/session";

/**
 * The human review an investor requests on an application: paying for it by card, answering
 * the reviewers' questions and withdrawing it. Requesting needs Portfolio with full access;
 * once paid, members can still answer and withdraw in a read-only workspace, as founders can
 * on their own Premium orders.
 */

const NOT_FOUND = "This application no longer exists.";
const NO_REVIEW = "There’s no human review on this application.";
const idSchema = z.uuid();

/**
 * A member of the investor workspace acting on the application's latest requested review.
 * Null when the application or the review isn't there, or the workspace can't see Portfolio.
 */
async function reviewOrder(slug: string, applicationId: string): Promise<{ ctx: WorkspaceContext; order: OrderRow } | null> {
  const ctx = await authorizeWorkspace(slug);
  const id = idSchema.safeParse(applicationId);
  if (ctx.workspace.kind !== "investor" || !canView(ctx.access, "portfolio") || !id.success) return null;
  const order = await latestReviewOrder(ctx.workspace.id, id.data);
  return order ? { ctx, order } : null;
}

/**
 * Starts the review, or resumes paying for the one already ordered: the unpaid Premium order
 * at the stage's price, then its Stripe Checkout session. Nothing is ordered while card
 * payments aren't set up.
 */
export async function requestReviewAction(slug: string, applicationId: string): Promise<ActionResult<{ url: string }>> {
  try {
    const ctx = await authorizeWorkspace(slug, { feature: "portfolio" });
    const id = idSchema.safeParse(applicationId);
    if (ctx.workspace.kind !== "investor" || !id.success) return fail(NOT_FOUND);
    const stripe = getStripe();
    if (!stripe || !paymentsReady()) return fail(REVIEW_PAYMENTS_NOT_READY);

    const start = await openReviewOrder(ctx.workspace.id, id.data, ctx.user.id);
    if (!start.ok) return fail(start.reason);
    if (start.created) refresh();
    const checkout = await checkoutForOrder(stripe, { order: start.order, workspace: ctx.workspace, email: ctx.user.email });
    if (checkout.status === "paid") return fail("Your payment went through. We’re confirming it with the bank; this page updates in a moment.");
    await recordAudit({
      workspaceId: ctx.workspace.id,
      actorType: "user",
      actorId: ctx.user.id,
      action: "evaluation_order.checkout_start",
      targetType: "evaluation_order",
      targetId: start.order.id,
      meta: { applicationId: id.data },
    });
    return ok({ url: checkout.url });
  } catch (error) {
    return toActionError(error);
  }
}

const withdrawSchema = z.object({ expectedRefundCents: z.number().int().nonnegative() });

/**
 * Withdraws the review: cancels it while unpaid, or refunds in full before G1 is signed and
 * half after, by the rules founders' Premium orders follow. The person who requested it or a
 * workspace owner.
 */
export async function withdrawReviewAction(
  slug: string,
  applicationId: string,
  input: z.input<typeof withdrawSchema>,
): Promise<ActionResult<WithdrawalTerms>> {
  try {
    const found = await reviewOrder(slug, applicationId);
    if (!found) return fail(NO_REVIEW);
    const parsed = withdrawSchema.safeParse(input);
    if (!parsed.success) return fail("Open the withdrawal again and confirm.");
    const { ctx, order } = found;
    if (!hasRole(ctx, "owner") && order.orderedBy !== ctx.user.id) {
      return fail("Only the person who requested this review or a workspace owner can withdraw it.");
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

const RULE = UPLOAD_RULES.order_input;
const NO_OPEN_QUESTION = "There’s no open question on this review any more.";

/** Answers and their uploads are only taken while a reviewer question is open. */
async function reviewWithQuestions(slug: string, applicationId: string) {
  const found = await reviewOrder(slug, applicationId);
  return found?.order.state === "questions" ? found : null;
}

const beginAnswerSchema = z.object({
  filename: z.string().trim().min(1, "Choose a file").max(200),
  contentType: z.enum(RULE.types, `Use ${RULE.label}.`),
  sizeBytes: z.number().int().positive().max(RULE.maxBytes, `That file is too large. Use ${RULE.label}.`),
});

/** Registers a pending evidence file for an answer and returns the presigned URL to upload it to. */
export async function beginReviewAnswerUploadAction(
  slug: string,
  applicationId: string,
  input: z.input<typeof beginAnswerSchema>,
): Promise<ActionResult<{ fileId: string; uploadUrl: string }>> {
  try {
    const found = await reviewWithQuestions(slug, applicationId);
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
export async function finishReviewAnswerUploadAction(slug: string, applicationId: string, fileId: string): Promise<ActionResult<{ fileId: string }>> {
  try {
    const found = await reviewWithQuestions(slug, applicationId);
    if (!found) return fail(NO_OPEN_QUESTION);
    const id = idSchema.safeParse(fileId);
    if (!id.success) return fail("That upload was not found. Try again.");
    const workspaceId = found.ctx.workspace.id;
    const [pending] = await getDb()
      .select({ purpose: files.purpose, uploadedBy: files.uploadedBy })
      .from(files)
      .where(and(eq(files.id, id.data), eq(files.workspaceId, workspaceId)))
      .limit(1);
    if (pending?.purpose !== "order_input" || pending.uploadedBy !== found.ctx.user.id) return fail("That upload was not found. Try again.");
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
 * Answers the reviewers' open questions from the application page: the answer goes into the
 * order thread, the paused clock restarts and the reviewer holding the open gate is told.
 */
export async function answerReviewQuestionsAction(
  slug: string,
  applicationId: string,
  input: z.input<typeof answerSchema>,
): Promise<ActionResult> {
  try {
    const found = await reviewOrder(slug, applicationId);
    if (!found) return fail(NO_REVIEW);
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
