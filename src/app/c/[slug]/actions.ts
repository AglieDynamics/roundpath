"use server";

import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { coinvestInvitees } from "@/db/schema";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { isoDate, moneyExact } from "@/lib/format";
import { clientIp } from "@/lib/http";
import { findPublicInvitee, notifyOfferResponse, type PublicInvitee } from "@/lib/lp/coinvest";
import { declineInputSchema, softCommitInputSchema } from "@/lib/lp/input";
import { offerState } from "@/lib/lp/rules";
import { consumeAttempt } from "@/lib/raise/links";

/**
 * Public co-invest response form. No session: the invitee's link slug is the capability.
 * Attempts are limited per visitor (also for unknown links, so slugs can't be probed) and
 * per invitee.
 */

const WINDOW_MS = 60 * 60_000;
const ATTEMPTS_PER_VISITOR = 20;
const ATTEMPTS_PER_INVITEE = 10;
const UNAVAILABLE = "This link doesn’t work. Ask the person who sent it for a new one.";
const CLOSED = "This offer has closed, so responses can’t be changed.";

type Guarded = { ok: true; invitee: PublicInvitee; ip: string | null; userAgent: string | null } | { ok: false; error: string };

async function guard(slug: string): Promise<Guarded> {
  const requestHeaders = await headers();
  const ip = clientIp(requestHeaders);
  if (!(await consumeAttempt(`coinvest.respond:${ip ?? "unknown"}`, ATTEMPTS_PER_VISITOR, WINDOW_MS))) {
    return { ok: false, error: "Too many attempts. Wait an hour, then try again." };
  }
  const invitee = await findPublicInvitee(slug);
  if (!invitee) return { ok: false, error: UNAVAILABLE };
  if (!invitee.managerAccepts || offerState(invitee.offer, isoDate(new Date())) !== "open") return { ok: false, error: CLOSED };
  if (!(await consumeAttempt(`coinvest.respond:${invitee.inviteeId}`, ATTEMPTS_PER_INVITEE, WINDOW_MS))) {
    return { ok: false, error: "Too many attempts. Wait an hour, then try again." };
  }
  return { ok: true, invitee, ip, userAgent: requestHeaders.get("user-agent") };
}

async function saveResponse(
  guarded: Extract<Guarded, { ok: true }>,
  values: { softAmount: number | null; softNote: string | null; declined: boolean },
): Promise<void> {
  const { invitee } = guarded;
  await getDb().transaction(async (tx) => {
    await tx
      .update(coinvestInvitees)
      .set({ ...values, respondedAt: new Date() })
      .where(and(eq(coinvestInvitees.id, invitee.inviteeId), eq(coinvestInvitees.offerId, invitee.offer.id)));
    await recordAudit(
      {
        workspaceId: invitee.workspaceId,
        actorType: "public",
        action: values.declined ? "coinvest_offer.decline" : "coinvest_offer.soft_commit",
        targetType: "coinvest_offer",
        targetId: invitee.offer.id,
        meta: { inviteeId: invitee.inviteeId, amount: values.softAmount, changed: invitee.respondedAt != null },
        ip: guarded.ip,
        userAgent: guarded.userAgent,
      },
      tx,
    );
  });
  await notifyOfferResponse(invitee.offer.id, {
    name: invitee.name,
    declined: values.declined,
    amount: values.softAmount,
    currency: invitee.offer.currency,
  });
}

export async function softCommitAction(slug: string, input: z.input<typeof softCommitInputSchema>): Promise<ActionResult> {
  try {
    const parsed = softCommitInputSchema.safeParse(input);
    if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
    const guarded = await guard(slug);
    if (!guarded.ok) return fail(guarded.error);
    const { offer } = guarded.invitee;
    if (offer.minimumTicket != null && parsed.data.amount < offer.minimumTicket) {
      return fail("Check the highlighted fields.", { amount: `The minimum ticket is ${moneyExact(offer.minimumTicket, offer.currency)}` });
    }

    await saveResponse(guarded, { softAmount: parsed.data.amount, softNote: parsed.data.note, declined: false });
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

export async function declineOfferAction(slug: string, input: z.input<typeof declineInputSchema>): Promise<ActionResult> {
  try {
    const parsed = declineInputSchema.safeParse(input);
    if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
    const guarded = await guard(slug);
    if (!guarded.ok) return fail(guarded.error);

    await saveResponse(guarded, { softAmount: null, softNote: parsed.data.note, declined: true });
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}
