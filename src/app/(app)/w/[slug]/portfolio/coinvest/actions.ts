"use server";

import { and, eq, inArray, isNull } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { coinvestInvitees, coinvestOffers, deals, lps } from "@/db/schema";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { randomToken } from "@/lib/crypto";
import { isoDate } from "@/lib/format";
import { sendOfferInvite } from "@/lib/lp/emails";
import { MAX_INVITEES_PER_SEND, inviteesInputSchema, offerInputSchema, parseRecipients } from "@/lib/lp/input";
import { offerState } from "@/lib/lp/rules";
import { authorizeWorkspace } from "@/lib/session";

const FEATURE = { feature: "lp_reporting" } as const;
const CHECK_FIELDS = "Check the highlighted fields.";
const OFFER_GONE = "That offer was not found. Reload the page and try again.";

export async function createOfferAction(
  slug: string,
  input: z.input<ReturnType<typeof offerInputSchema>>,
): Promise<ActionResult<{ offerId: string }>> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const parsed = offerInputSchema(isoDate(new Date())).safeParse(input);
    if (!parsed.success) return fail(CHECK_FIELDS, zodFieldErrors(parsed.error));
    const workspaceId = ctx.workspace.id;
    const [deal] = await getDb()
      .select({ id: deals.id })
      .from(deals)
      .where(and(eq(deals.id, parsed.data.dealId), eq(deals.workspaceId, workspaceId)))
      .limit(1);
    if (!deal) return fail(CHECK_FIELDS, { dealId: "Pick one of your deals" });

    const created = await getDb().transaction(async (tx) => {
      const [row] = await tx
        .insert(coinvestOffers)
        .values({ workspaceId, ...parsed.data, createdBy: ctx.user.id })
        .returning({ id: coinvestOffers.id });
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "coinvest_offer.create",
          targetType: "coinvest_offer",
          targetId: row!.id,
          meta: { dealId: deal.id, allocation: parsed.data.allocation, currency: parsed.data.currency, deadline: parsed.data.deadline },
        },
        tx,
      );
      return row!;
    });

    refresh();
    return ok({ offerId: created.id });
  } catch (error) {
    return toActionError(error);
  }
}

export async function inviteToOfferAction(
  slug: string,
  offerId: string,
  input: z.input<typeof inviteesInputSchema>,
): Promise<ActionResult<{ invited: number; alreadyInvited: number }>> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const id = z.uuid().safeParse(offerId);
    if (!id.success) return fail(OFFER_GONE);
    const parsed = inviteesInputSchema.safeParse(input);
    if (!parsed.success) return fail(CHECK_FIELDS, zodFieldErrors(parsed.error));
    const others = parseRecipients(parsed.data.others);
    if (!others.ok) {
      return fail(CHECK_FIELDS, { others: `These lines aren’t a name and email address: ${others.invalid.slice(0, 5).join("; ")}` });
    }
    const workspaceId = ctx.workspace.id;
    const db = getDb();

    const [offer] = await db
      .select({ id: coinvestOffers.id, title: coinvestOffers.title, deadline: coinvestOffers.deadline, closedAt: coinvestOffers.closedAt })
      .from(coinvestOffers)
      .where(and(eq(coinvestOffers.id, id.data), eq(coinvestOffers.workspaceId, workspaceId)))
      .limit(1);
    if (!offer) return fail(OFFER_GONE);
    if (offerState(offer, isoDate(new Date())) !== "open") return fail("This offer is closed or past its deadline, so no one new can be invited.");

    const chosenLps =
      parsed.data.lpIds.length > 0
        ? await db
            .select({ id: lps.id, name: lps.name, email: lps.email })
            .from(lps)
            .where(and(eq(lps.workspaceId, workspaceId), inArray(lps.id, parsed.data.lpIds)))
        : [];
    const recipients = new Map<string, { lpId: string | null; name: string; email: string }>();
    for (const lp of chosenLps) recipients.set(lp.email.toLowerCase(), { lpId: lp.id, name: lp.name, email: lp.email.toLowerCase() });
    for (const r of others.recipients) if (!recipients.has(r.email)) recipients.set(r.email, { lpId: null, ...r });
    if (recipients.size === 0) return fail("Pick LPs or add people to invite.", { others: "Add at least one person" });
    if (recipients.size > MAX_INVITEES_PER_SEND) return fail(`Invite at most ${MAX_INVITEES_PER_SEND} people at once.`);

    const inserted = await db.transaction(async (tx) => {
      const rows = await tx
        .insert(coinvestInvitees)
        .values([...recipients.values()].map((r) => ({ offerId: offer.id, ...r, slug: randomToken(16) })))
        .onConflictDoNothing({ target: [coinvestInvitees.offerId, coinvestInvitees.email] })
        .returning({ id: coinvestInvitees.id, name: coinvestInvitees.name, email: coinvestInvitees.email, slug: coinvestInvitees.slug });
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "coinvest_offer.invite",
          targetType: "coinvest_offer",
          targetId: offer.id,
          meta: { invited: rows.length, alreadyInvited: recipients.size - rows.length },
        },
        tx,
      );
      return rows;
    });

    for (const invitee of inserted) {
      await sendOfferInvite({
        email: invitee.email,
        name: invitee.name,
        managerName: ctx.workspace.name,
        title: offer.title,
        deadline: offer.deadline,
        slug: invitee.slug,
      });
    }
    refresh();
    return ok({ invited: inserted.length, alreadyInvited: recipients.size - inserted.length });
  } catch (error) {
    return toActionError(error);
  }
}

export async function closeOfferAction(slug: string, offerId: string): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const id = z.uuid().safeParse(offerId);
    if (!id.success) return fail(OFFER_GONE);
    const workspaceId = ctx.workspace.id;

    const closed = await getDb().transaction(async (tx) => {
      const [row] = await tx
        .update(coinvestOffers)
        .set({ closedAt: new Date() })
        .where(and(eq(coinvestOffers.id, id.data), eq(coinvestOffers.workspaceId, workspaceId), isNull(coinvestOffers.closedAt)))
        .returning({ id: coinvestOffers.id });
      if (!row) return false;
      await recordAudit(
        { workspaceId, actorType: "user", actorId: ctx.user.id, action: "coinvest_offer.close", targetType: "coinvest_offer", targetId: row.id },
        tx,
      );
      return true;
    });
    if (!closed) return fail("This offer is already closed or was not found. Reload the page.");

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}
