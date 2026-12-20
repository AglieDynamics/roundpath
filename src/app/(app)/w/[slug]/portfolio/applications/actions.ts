"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import type { Actor } from "@/lib/api/actor";
import { clientIp } from "@/lib/http";
import { rescoreApplication } from "@/lib/intake/scoring";
import { reviewApplication, type ReviewInput, type ReviewResult } from "@/lib/intake/triage";
import { APPLICATION_STATUS_LABEL, PASS_REASON_MAX, REPLY_MAX } from "@/lib/intake/triage-rules";
import { AuthorizationError, authorizeWorkspace, type WorkspaceContext } from "@/lib/session";

/**
 * Triage decisions from the Applications page. Members with Portfolio access decide; scores
 * never decide for them. Each decision is audited and announced to webhooks in lib/intake/triage.
 */

const idSchema = z.uuid();
const NOT_FOUND = "This application no longer exists.";

async function investorContext(slug: string): Promise<{ ctx: WorkspaceContext; actor: Actor }> {
  // Request data first, then the session and config.
  const h = await headers();
  const ctx = await authorizeWorkspace(slug, { feature: "portfolio" });
  if (ctx.workspace.kind !== "investor") throw new AuthorizationError("Applications belong to investor workspaces.");
  return { ctx, actor: { actorType: "user", actorId: ctx.user.id, ip: clientIp(h), userAgent: h.get("user-agent") } };
}

function reviewFailure(result: Exclude<ReviewResult, { ok: true }>, to: ReviewInput["to"]): ActionResult<never> {
  if (result.reason === "missing") return fail(NOT_FOUND);
  return fail(
    `This application is ${APPLICATION_STATUS_LABEL[result.from].toLowerCase()} now, so it can’t move to ${APPLICATION_STATUS_LABEL[to].toLowerCase()}. Reload to see its latest state.`,
  );
}

async function decide(slug: string, id: string, input: ReviewInput): Promise<ActionResult<{ dealId: string | null }>> {
  if (!idSchema.safeParse(id).success) return fail(NOT_FOUND);
  const { ctx, actor } = await investorContext(slug);
  const result = await reviewApplication(ctx.workspace, id, input, actor, { email: ctx.user.email });
  if (!result.ok) return reviewFailure(result, input.to);
  refresh();
  return ok({ dealId: result.dealId });
}

/** Moves the application to screening and creates its deal in the pipeline. */
export async function moveToScreeningAction(slug: string, id: string): Promise<ActionResult<{ dealId: string | null }>> {
  try {
    return await decide(slug, id, { to: "screening", passReason: null, founderMessage: null });
  } catch (error) {
    return toActionError(error);
  }
}

const passSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1, "Note why you’re passing; only your team sees it")
    .max(PASS_REASON_MAX, `Keep the reason under ${PASS_REASON_MAX} characters`),
  sendReply: z.boolean(),
  reply: z.string().trim().max(REPLY_MAX, `Keep the reply under ${REPLY_MAX} characters`),
}).refine((v) => !v.sendReply || v.reply.length > 0, { path: ["reply"], message: "Write the reply, or turn off emailing it" });

export type PassInput = z.input<typeof passSchema>;

/** Passes, keeping the reason for the team and emailing the edited reply to the founder. */
export async function passApplicationAction(slug: string, id: string, input: PassInput): Promise<ActionResult<{ dealId: string | null }>> {
  try {
    const parsed = passSchema.safeParse(input);
    if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
    const { reason, sendReply, reply } = parsed.data;
    return await decide(slug, id, { to: "passed", passReason: reason, founderMessage: sendReply ? reply : null });
  } catch (error) {
    return toActionError(error);
  }
}

const moreInfoSchema = z.object({
  message: z.string().trim().min(1, "Write what you’d like the founder to send").max(REPLY_MAX, `Keep it under ${REPLY_MAX} characters`),
});

export type MoreInfoInput = z.input<typeof moreInfoSchema>;

/** Emails the founder asking for more material. */
export async function requestMoreInfoAction(slug: string, id: string, input: MoreInfoInput): Promise<ActionResult<{ dealId: string | null }>> {
  try {
    const parsed = moreInfoSchema.safeParse(input);
    if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
    return await decide(slug, id, { to: "more_info_requested", passReason: null, founderMessage: parsed.data.message });
  } catch (error) {
    return toActionError(error);
  }
}

/** Scores the application again with a new scorecard. */
export async function rescoreApplicationAction(slug: string, id: string): Promise<ActionResult> {
  try {
    if (!idSchema.safeParse(id).success) return fail(NOT_FOUND);
    const { ctx, actor } = await investorContext(slug);
    const result = await rescoreApplication(ctx.workspace.id, id, actor);
    if (result === "missing") return fail(NOT_FOUND);
    if (result === "busy") return fail("Scoring is still running. It finishes within ten minutes of the last request.");
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}
