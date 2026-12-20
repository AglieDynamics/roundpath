import "server-only";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { coinvestInvitees, coinvestOffers, deals, subscriptions, user, workspaces } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { canUse, computeAccess } from "@/lib/entitlements";
import { env } from "@/lib/env";
import { moneyExact } from "@/lib/format";
import { absoluteUrl } from "@/lib/http";
import { enqueueJob } from "@/lib/jobs/queue";
import type { DealStage } from "@/lib/taxonomy";
import { isOfferSlug } from "./rules";

/** Co-invest offers: a deal shared with LPs or co-investors to collect soft commitments. */

export type OfferRow = {
  id: string;
  dealId: string;
  dealName: string;
  title: string;
  currency: string;
  allocation: number | null;
  minimumTicket: number | null;
  deadline: string | null;
  closedAt: Date | null;
  createdAt: Date;
  invited: number;
  responded: number;
  softTotal: number;
};

const offerColumns = {
  id: coinvestOffers.id,
  dealId: coinvestOffers.dealId,
  dealName: deals.companyName,
  title: coinvestOffers.title,
  currency: coinvestOffers.currency,
  allocation: coinvestOffers.allocation,
  minimumTicket: coinvestOffers.minimumTicket,
  deadline: coinvestOffers.deadline,
  closedAt: coinvestOffers.closedAt,
  createdAt: coinvestOffers.createdAt,
  invited: sql<number>`(select count(*)::int from ${coinvestInvitees} where ${coinvestInvitees.offerId} = ${coinvestOffers.id})`,
  responded: sql<number>`(select count(*)::int from ${coinvestInvitees} where ${coinvestInvitees.offerId} = ${coinvestOffers.id} and ${coinvestInvitees.respondedAt} is not null)`,
  softTotal: sql<number>`(select coalesce(sum(${coinvestInvitees.softAmount}), 0)::float8 from ${coinvestInvitees} where ${coinvestInvitees.offerId} = ${coinvestOffers.id} and ${coinvestInvitees.declined} = false)`,
};

/** The workspace's offers, newest first, with invite and response counts and the soft-committed total. */
export async function listOffers(workspaceId: string): Promise<OfferRow[]> {
  return getDb()
    .select(offerColumns)
    .from(coinvestOffers)
    .innerJoin(deals, and(eq(deals.id, coinvestOffers.dealId), eq(deals.workspaceId, workspaceId)))
    .where(eq(coinvestOffers.workspaceId, workspaceId))
    .orderBy(desc(coinvestOffers.createdAt));
}

export type OfferDetail = OfferRow & { summary: string };

export async function findOffer(workspaceId: string, offerId: string): Promise<OfferDetail | null> {
  const [row] = await getDb()
    .select({ ...offerColumns, summary: coinvestOffers.summary })
    .from(coinvestOffers)
    .innerJoin(deals, and(eq(deals.id, coinvestOffers.dealId), eq(deals.workspaceId, workspaceId)))
    .where(and(eq(coinvestOffers.id, offerId), eq(coinvestOffers.workspaceId, workspaceId)))
    .limit(1);
  return row ?? null;
}

export type InviteeRow = {
  id: string;
  lpId: string | null;
  name: string;
  email: string;
  viewedAt: Date | null;
  softAmount: number | null;
  softNote: string | null;
  respondedAt: Date | null;
  declined: boolean;
  createdAt: Date;
};

/** Everyone invited to one of the workspace's offers, by name. */
export async function listInvitees(workspaceId: string, offerId: string): Promise<InviteeRow[]> {
  return getDb()
    .select({
      id: coinvestInvitees.id,
      lpId: coinvestInvitees.lpId,
      name: coinvestInvitees.name,
      email: coinvestInvitees.email,
      viewedAt: coinvestInvitees.viewedAt,
      softAmount: coinvestInvitees.softAmount,
      softNote: coinvestInvitees.softNote,
      respondedAt: coinvestInvitees.respondedAt,
      declined: coinvestInvitees.declined,
      createdAt: coinvestInvitees.createdAt,
    })
    .from(coinvestInvitees)
    .innerJoin(coinvestOffers, and(eq(coinvestOffers.id, coinvestInvitees.offerId), eq(coinvestOffers.workspaceId, workspaceId)))
    .where(eq(coinvestInvitees.offerId, offerId))
    .orderBy(asc(coinvestInvitees.name));
}

export type DealChoice = { id: string; name: string; stage: DealStage; currency: string };

/** The workspace's deals to build an offer from, most recently updated first. */
export async function listDealChoices(workspaceId: string): Promise<DealChoice[]> {
  return getDb()
    .select({ id: deals.id, name: deals.companyName, stage: deals.stage, currency: deals.currency })
    .from(deals)
    .where(eq(deals.workspaceId, workspaceId))
    .orderBy(desc(deals.updatedAt));
}

export type PublicInvitee = {
  inviteeId: string;
  name: string;
  viewedAt: Date | null;
  softAmount: number | null;
  softNote: string | null;
  respondedAt: Date | null;
  declined: boolean;
  offer: {
    id: string;
    title: string;
    summary: string;
    dealName: string;
    currency: string;
    allocation: number | null;
    minimumTicket: number | null;
    deadline: string | null;
    closedAt: Date | null;
  };
  workspaceId: string;
  managerName: string;
  /** The manager's plan still includes co-invest with write access. */
  managerAccepts: boolean;
};

/** The invitee behind a /c/{slug} link with their offer, or null for any slug that isn't one. */
export async function findPublicInvitee(slug: string): Promise<PublicInvitee | null> {
  if (!isOfferSlug(slug)) return null;
  const [row] = await getDb()
    .select({
      inviteeId: coinvestInvitees.id,
      name: coinvestInvitees.name,
      viewedAt: coinvestInvitees.viewedAt,
      softAmount: coinvestInvitees.softAmount,
      softNote: coinvestInvitees.softNote,
      respondedAt: coinvestInvitees.respondedAt,
      declined: coinvestInvitees.declined,
      offerId: coinvestOffers.id,
      title: coinvestOffers.title,
      summary: coinvestOffers.summary,
      dealName: deals.companyName,
      currency: coinvestOffers.currency,
      allocation: coinvestOffers.allocation,
      minimumTicket: coinvestOffers.minimumTicket,
      deadline: coinvestOffers.deadline,
      closedAt: coinvestOffers.closedAt,
      workspaceId: workspaces.id,
      managerName: workspaces.name,
      subscription: subscriptions,
    })
    .from(coinvestInvitees)
    .innerJoin(coinvestOffers, eq(coinvestOffers.id, coinvestInvitees.offerId))
    .innerJoin(deals, and(eq(deals.id, coinvestOffers.dealId), eq(deals.workspaceId, coinvestOffers.workspaceId)))
    .innerJoin(workspaces, eq(workspaces.id, coinvestOffers.workspaceId))
    .leftJoin(subscriptions, eq(subscriptions.workspaceId, coinvestOffers.workspaceId))
    .where(eq(coinvestInvitees.slug, slug))
    .limit(1);
  if (!row) return null;
  return {
    inviteeId: row.inviteeId,
    name: row.name,
    viewedAt: row.viewedAt,
    softAmount: row.softAmount,
    softNote: row.softNote,
    respondedAt: row.respondedAt,
    declined: row.declined,
    offer: {
      id: row.offerId,
      title: row.title,
      summary: row.summary,
      dealName: row.dealName,
      currency: row.currency,
      allocation: row.allocation,
      minimumTicket: row.minimumTicket,
      deadline: row.deadline,
      closedAt: row.closedAt,
    },
    workspaceId: row.workspaceId,
    managerName: row.managerName,
    managerAccepts: canUse(computeAccess(row.subscription), "lp_reporting"),
  };
}

/** Tells whoever created the offer that an invitee responded, with a link to the responses. */
export async function notifyOfferResponse(
  offerId: string,
  response: { name: string; declined: boolean; amount: number | null; currency: string },
): Promise<void> {
  const [row] = await getDb()
    .select({ email: user.email, title: coinvestOffers.title, workspaceSlug: workspaces.slug })
    .from(coinvestOffers)
    .innerJoin(user, eq(user.id, coinvestOffers.createdBy))
    .innerJoin(workspaces, eq(workspaces.id, coinvestOffers.workspaceId))
    .where(eq(coinvestOffers.id, offerId))
    .limit(1);
  if (!row) return;
  const what = response.declined
    ? `${response.name} declined ${row.title}.`
    : `${response.name} soft-committed ${moneyExact(response.amount, response.currency)} to ${row.title}.`;
  await enqueueJob("email.send", {
    to: row.email,
    subject: response.declined ? `${response.name} declined your co-invest offer` : `New soft commitment: ${response.name}`,
    text: [what, "", "See every response:", absoluteUrl(`/w/${row.workspaceSlug}/portfolio/coinvest/${offerId}`, env.APP_URL)].join("\n"),
  });
}

/** Marks the invitee's first visit to their link (audited once); later visits change nothing. */
export async function recordFirstView(invitee: PublicInvitee, request: { ip: string | null; userAgent: string | null }): Promise<void> {
  await getDb().transaction(async (tx) => {
    const [row] = await tx
      .update(coinvestInvitees)
      .set({ viewedAt: new Date() })
      .where(and(eq(coinvestInvitees.id, invitee.inviteeId), isNull(coinvestInvitees.viewedAt)))
      .returning({ id: coinvestInvitees.id });
    if (!row) return;
    await recordAudit(
      {
        workspaceId: invitee.workspaceId,
        actorType: "public",
        action: "coinvest_offer.view",
        targetType: "coinvest_offer",
        targetId: invitee.offer.id,
        meta: { inviteeId: invitee.inviteeId },
        ip: request.ip,
        userAgent: request.userAgent,
      },
      tx,
    );
  });
}
