"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { evaluationOrders } from "@/db/schema";
import { fail, ok, toActionError, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { canUse } from "@/lib/entitlements";
import { enqueueEvaluationDraft } from "@/lib/evaluate/draft-job";
import { getOrder, includedProOrdersThisMonth } from "@/lib/evaluate/orders";
import { PRO_INCLUDED_PER_MONTH } from "@/lib/evaluate/tiers";
import { authorizeWorkspace } from "@/lib/session";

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
