"use server";

import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { z } from "zod";
import { getDb } from "@/db";
import { companyUpdates } from "@/db/schema";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { date, isoDate } from "@/lib/format";
import { clientIp } from "@/lib/http";
import { updateInputSchema } from "@/lib/portfolio/updates-input";
import {
  findPostedUpdate,
  findUpdateTarget,
  notifyUpdateReceived,
  readSubmitterClaims,
  rememberSubmission,
  type PostedUpdate,
} from "@/lib/portfolio/updates";
import { EDIT_WINDOW_DAYS, computeRunway, periodLabel, withinEditWindow } from "@/lib/portfolio/updates-rules";
import { consumeAttempt } from "@/lib/raise/links";
import { emitUpdateReceived } from "@/lib/webhooks/portfolio-events";

/**
 * Public founder update form. No session: the link slug is the capability, and editing a
 * sent update needs the signed cookie set in the browser that sent it.
 */

const WINDOW_MS = 60 * 60_000;
const ATTEMPTS_PER_VISITOR = 10;
const ATTEMPTS_PER_COMPANY = 30;

const UNAVAILABLE = "This link doesn’t work any more. Ask the investor who sent it for a new one.";

export async function submitUpdateAction(
  slug: string,
  input: z.input<ReturnType<typeof updateInputSchema>>,
): Promise<ActionResult<{ period: string; edited: boolean }>> {
  try {
    const requestHeaders = await headers();
    const now = new Date();
    const parsed = updateInputSchema(isoDate(now)).safeParse(input);
    if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
    const data = parsed.data;

    const target = await findUpdateTarget(slug);
    if (!target) return fail(UNAVAILABLE);
    if (!target.updatesEnabled || !target.workspaceAccepts) {
      return fail(`${target.workspaceName} isn’t taking updates through this link right now.`);
    }

    const ip = clientIp(requestHeaders);
    const allowed =
      (await consumeAttempt(`company_update.submit:${target.companyId}:${ip ?? "unknown"}`, ATTEMPTS_PER_VISITOR, WINDOW_MS)) &&
      (await consumeAttempt(`company_update.submit:${target.companyId}`, ATTEMPTS_PER_COMPANY, WINDOW_MS));
    if (!allowed) return fail("Too many attempts. Wait an hour, then try again.");

    const figures = {
      currency: data.currency,
      mrr: data.mrr,
      burn: data.burn,
      cash: data.cash,
      runwayMonths: data.runwayMonths ?? computeRunway(data.cash, data.burn),
      headcount: data.headcount,
      highlights: data.highlights,
      asks: data.asks,
      submittedByEmail: data.email,
    };
    const userAgent = requestHeaders.get("user-agent");
    const db = getDb();

    const existing = await findPostedUpdate(target.companyId, data.period);
    if (existing) {
      const claims = await readSubmitterClaims(target.companyId);
      if (!claims?.ids.includes(existing.id) || !withinEditWindow(existing.submittedAt, now)) {
        return fail(
          `An update for ${periodLabel(data.period)} was already sent on ${date(existing.submittedAt)}. Only the person who sent it can change it, from the same browser, within ${EDIT_WINDOW_DAYS} days. Pick another month, or ask ${target.workspaceName} to note the change.`,
          { period: "This month already has an update" },
        );
      }
      await db.transaction(async (tx) => {
        await tx
          .update(companyUpdates)
          .set(figures)
          .where(and(eq(companyUpdates.id, existing.id), eq(companyUpdates.companyId, target.companyId)));
        await recordAudit(
          {
            workspaceId: target.workspaceId,
            actorType: "public",
            action: "company_update.edit",
            targetType: "company_update",
            targetId: existing.id,
            meta: { companyId: target.companyId, period: data.period, email: data.email },
            ip,
            userAgent,
          },
          tx,
        );
      });
      await rememberSubmission(target.companyId, slug, existing.id);
      return ok({ period: data.period, edited: true });
    }

    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(companyUpdates)
        .values({ companyId: target.companyId, period: data.period, ...figures, submittedAt: now })
        .onConflictDoNothing({ target: [companyUpdates.companyId, companyUpdates.period] })
        .returning({ id: companyUpdates.id });
      if (!row) return null;
      await recordAudit(
        {
          workspaceId: target.workspaceId,
          actorType: "public",
          action: "company_update.submit",
          targetType: "company_update",
          targetId: row.id,
          meta: { companyId: target.companyId, period: data.period, email: data.email },
          ip,
          userAgent,
        },
        tx,
      );
      return row;
    });
    if (!created) {
      return fail(`An update for ${periodLabel(data.period)} arrived a moment ago. Reload the page to see where it stands.`, {
        period: "This month already has an update",
      });
    }

    await rememberSubmission(target.companyId, slug, created.id);
    const posted: PostedUpdate = { id: created.id, period: data.period, submittedAt: now, ...figures };
    await notifyUpdateReceived(target, posted);
    await emitUpdateReceived(target.workspaceId, created.id);
    return ok({ period: data.period, edited: false });
  } catch (error) {
    return toActionError(error);
  }
}
