import "server-only";
import { and, asc, count, desc, eq, gt, inArray, isNull, max, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { evaluationOrders, raiseInvestors, sharedReports, sharedReportViews } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { hmacSha256Hex, randomToken, safeEqual } from "@/lib/crypto";
import { env } from "@/lib/env";
import type { OrderRow } from "./orders";
import { loadReportContent, reportHash } from "./premium-orders";

/**
 * Released Premium reports shared with investors the founder chooses. Each share is its own
 * tracked link (`/r/{slug}`, a 128-bit random slug) carrying the SHA-256 of the report as
 * released, which `/verify/{id}` recomputes to show the copy was signed and not edited.
 * Nothing is published to anyone the founder didn't pick, and revoking a link stops it.
 */

const SHARE_SLUG = /^[A-Za-z0-9_-]{22}$/;
/** Views by the same browser closer together than this count once. */
const VIEW_WINDOW_MS = 30 * 60_000;
const SHAREABLE_STATES = ["released", "shared"] as const;

export function isShareSlug(value: string): boolean {
  return SHARE_SLUG.test(value);
}

export function isShareable(order: Pick<OrderRow, "tier" | "state" | "releasedAt">): boolean {
  return order.tier === "premium" && order.releasedAt !== null && (SHAREABLE_STATES as readonly string[]).includes(order.state);
}

// ---------- the founder's shares ----------

export type ShareSummary = {
  id: string;
  slug: string;
  recipientLabel: string;
  raiseInvestorId: string | null;
  createdAt: Date;
  revokedAt: Date | null;
  views: number;
  lastViewedAt: Date | null;
};

async function viewStats(shareIds: readonly string[]): Promise<Map<string, { views: number; lastViewedAt: Date | null }>> {
  if (shareIds.length === 0) return new Map();
  const rows = await getDb()
    .select({ id: sharedReportViews.sharedReportId, views: count(), lastViewedAt: max(sharedReportViews.viewedAt) })
    .from(sharedReportViews)
    .where(inArray(sharedReportViews.sharedReportId, [...shareIds]))
    .groupBy(sharedReportViews.sharedReportId);
  return new Map(rows.map((r) => [r.id, { views: r.views, lastViewedAt: r.lastViewedAt }]));
}

/** Every link made for an order, newest first, with how often each was opened. */
export async function listShares(orderId: string, workspaceId: string): Promise<ShareSummary[]> {
  const rows = await getDb()
    .select({
      id: sharedReports.id,
      slug: sharedReports.slug,
      recipientLabel: sharedReports.recipientLabel,
      raiseInvestorId: sharedReports.raiseInvestorId,
      createdAt: sharedReports.createdAt,
      revokedAt: sharedReports.revokedAt,
    })
    .from(sharedReports)
    .where(and(eq(sharedReports.orderId, orderId), eq(sharedReports.workspaceId, workspaceId)))
    .orderBy(desc(sharedReports.createdAt));
  const stats = await viewStats(rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, views: stats.get(r.id)?.views ?? 0, lastViewedAt: stats.get(r.id)?.lastViewedAt ?? null }));
}

export type ShareCandidate = { id: string; name: string };

/** Investors on the workspace's raise board, to pick who receives the report. */
export async function shareCandidates(workspaceId: string): Promise<ShareCandidate[]> {
  return getDb()
    .select({ id: raiseInvestors.id, name: raiseInvestors.name })
    .from(raiseInvestors)
    .where(eq(raiseInvestors.workspaceId, workspaceId))
    .orderBy(asc(raiseInvestors.name));
}

export type ShareRequest = {
  order: OrderRow;
  userId: string;
  /** Raise board investors; each gets their own link. */
  investorIds: readonly string[];
  /** Or one link for someone not on the board, named by this label. */
  label: string | null;
};

export type ShareResult = { created: number; alreadyShared: number } | { error: "not_shareable" | "unknown_investor" };

/**
 * Makes one link per chosen investor (an investor who already has a live link to this
 * report keeps it) and one for the label, all carrying the hash of the report as released.
 * The first share moves the order to "shared". Audited per link.
 */
export async function createShares(request: ShareRequest): Promise<ShareResult> {
  const { order, userId } = request;
  if (!isShareable(order)) return { error: "not_shareable" };
  const content = await loadReportContent(order);
  if (!content) return { error: "not_shareable" };
  const contentHash = reportHash(content);
  const investorIds = [...new Set(request.investorIds)];

  return getDb().transaction(async (tx) => {
    const [current] = await tx
      .select({ state: evaluationOrders.state })
      .from(evaluationOrders)
      .where(and(eq(evaluationOrders.id, order.id), eq(evaluationOrders.workspaceId, order.workspaceId)))
      .for("update");
    if (!current || !(SHAREABLE_STATES as readonly string[]).includes(current.state)) return { error: "not_shareable" as const };

    const investors =
      investorIds.length === 0
        ? []
        : await tx
            .select({ id: raiseInvestors.id, name: raiseInvestors.name })
            .from(raiseInvestors)
            .where(and(eq(raiseInvestors.workspaceId, order.workspaceId), inArray(raiseInvestors.id, investorIds)));
    if (investors.length !== investorIds.length) return { error: "unknown_investor" as const };

    const live =
      investorIds.length === 0
        ? []
        : await tx
            .select({ raiseInvestorId: sharedReports.raiseInvestorId })
            .from(sharedReports)
            .where(and(eq(sharedReports.orderId, order.id), isNull(sharedReports.revokedAt), inArray(sharedReports.raiseInvestorId, investorIds)));
    const hasLink = new Set(live.map((l) => l.raiseInvestorId));
    const recipients = [
      ...investors.filter((i) => !hasLink.has(i.id)).map((i) => ({ raiseInvestorId: i.id, recipientLabel: i.name })),
      ...(request.label ? [{ raiseInvestorId: null, recipientLabel: request.label }] : []),
    ];
    if (recipients.length === 0) return { created: 0, alreadyShared: hasLink.size };

    const rows = await tx
      .insert(sharedReports)
      .values(
        recipients.map((r) => ({
          orderId: order.id,
          workspaceId: order.workspaceId,
          raiseInvestorId: r.raiseInvestorId,
          recipientLabel: r.recipientLabel,
          slug: randomToken(16),
          contentHash,
          createdBy: userId,
        })),
      )
      .returning({ id: sharedReports.id, raiseInvestorId: sharedReports.raiseInvestorId });
    if (current.state === "released") {
      await tx.update(evaluationOrders).set({ state: "shared" }).where(eq(evaluationOrders.id, order.id));
    }
    for (const row of rows) {
      await recordAudit(
        {
          workspaceId: order.workspaceId,
          actorType: "user",
          actorId: userId,
          action: "shared_report.create",
          targetType: "shared_report",
          targetId: row.id,
          meta: { orderId: order.id, raiseInvestorId: row.raiseInvestorId, contentHash },
        },
        tx,
      );
    }
    return { created: rows.length, alreadyShared: hasLink.size };
  });
}

/** Turns a link off for good. False when it isn't this workspace's or is already off. */
export async function revokeShare(workspaceId: string, shareId: string, userId: string): Promise<boolean> {
  return getDb().transaction(async (tx) => {
    const [row] = await tx
      .update(sharedReports)
      .set({ revokedAt: new Date() })
      .where(and(eq(sharedReports.id, shareId), eq(sharedReports.workspaceId, workspaceId), isNull(sharedReports.revokedAt)))
      .returning({ id: sharedReports.id, orderId: sharedReports.orderId });
    if (!row) return false;
    await recordAudit(
      { workspaceId, actorType: "user", actorId: userId, action: "shared_report.revoke", targetType: "shared_report", targetId: row.id, meta: { orderId: row.orderId } },
      tx,
    );
    return true;
  });
}

// ---------- the public side ----------

export type PublicShare = {
  id: string;
  slug: string;
  workspaceId: string;
  recipientLabel: string;
  contentHash: string;
  revokedAt: Date | null;
  createdAt: Date;
  order: OrderRow;
};

async function findShare(where: SQL): Promise<PublicShare | null> {
  const [row] = await getDb()
    .select({ share: sharedReports, order: evaluationOrders })
    .from(sharedReports)
    .innerJoin(evaluationOrders, and(eq(evaluationOrders.id, sharedReports.orderId), eq(evaluationOrders.workspaceId, sharedReports.workspaceId)))
    .where(where)
    .limit(1);
  if (!row || !isShareable(row.order)) return null;
  const { share } = row;
  return {
    id: share.id,
    slug: share.slug,
    workspaceId: share.workspaceId,
    recipientLabel: share.recipientLabel,
    contentHash: share.contentHash,
    revokedAt: share.revokedAt,
    createdAt: share.createdAt,
    order: row.order,
  };
}

/** A live shared report by its link slug. Unknown, malformed and revoked slugs all give null. */
export async function findLiveShare(slug: string): Promise<PublicShare | null> {
  if (!isShareSlug(slug)) return null;
  const share = await findShare(eq(sharedReports.slug, slug));
  return share?.revokedAt === null ? share : null;
}

/** A shared report by id for its verification page, revoked or not. */
export async function findShareForVerification(id: string): Promise<PublicShare | null> {
  return findShare(eq(sharedReports.id, id));
}

/** Whether the report as stored now still hashes to what was shared. */
export async function verifyShare(share: PublicShare): Promise<{ currentHash: string | null; matches: boolean }> {
  const content = await loadReportContent(share.order);
  if (!content) return { currentHash: null, matches: false };
  const currentHash = reportHash(content);
  return { currentHash, matches: safeEqual(currentHash, share.contentHash) };
}

/** The visitor id stored with views: derived per link, so one browser can't be followed across links. */
export function shareVisitorId(shareId: string, token: string): string {
  return hmacSha256Hex(env.APP_ENCRYPTION_KEY, `report-visitor:v1:${shareId}:${token}`).slice(0, 32);
}

/** Logs a view of a live link, once per visitor per half hour, and audits it. */
export async function recordShareView(share: PublicShare, input: { visitorId: string; ip: string | null; userAgent: string | null }): Promise<void> {
  const now = new Date();
  await getDb().transaction(async (tx) => {
    // Serialises views per link, so a double load counts once.
    await tx.select({ id: sharedReports.id }).from(sharedReports).where(eq(sharedReports.id, share.id)).for("update");
    const [recent] = await tx
      .select({ id: sharedReportViews.id })
      .from(sharedReportViews)
      .where(
        and(
          eq(sharedReportViews.sharedReportId, share.id),
          eq(sharedReportViews.visitorId, input.visitorId),
          gt(sharedReportViews.viewedAt, new Date(now.getTime() - VIEW_WINDOW_MS)),
        ),
      )
      .limit(1);
    if (recent) return;
    const [view] = await tx
      .insert(sharedReportViews)
      .values({ sharedReportId: share.id, visitorId: input.visitorId, viewedAt: now, ip: input.ip })
      .returning({ id: sharedReportViews.id });
    await recordAudit(
      {
        workspaceId: share.workspaceId,
        actorType: "public",
        action: "shared_report.view",
        targetType: "shared_report",
        targetId: share.id,
        meta: { viewId: view!.id, orderId: share.order.id },
        ip: input.ip,
        userAgent: input.userAgent,
      },
      tx,
    );
  });
}

// ---------- the raise board's investor page ----------

export type InvestorSharedReport = {
  id: string;
  orderId: string;
  companyName: string;
  sharedAt: Date;
  revokedAt: Date | null;
  views: number;
  lastViewedAt: Date | null;
};

/** The evaluation reports shared with one raise board investor, newest first. */
export async function loadSharedReportsForInvestor(workspaceId: string, raiseInvestorId: string): Promise<InvestorSharedReport[]> {
  const rows = await getDb()
    .select({
      id: sharedReports.id,
      orderId: sharedReports.orderId,
      companyName: evaluationOrders.companyName,
      sharedAt: sharedReports.createdAt,
      revokedAt: sharedReports.revokedAt,
    })
    .from(sharedReports)
    .innerJoin(evaluationOrders, and(eq(evaluationOrders.id, sharedReports.orderId), eq(evaluationOrders.workspaceId, workspaceId)))
    .where(and(eq(sharedReports.workspaceId, workspaceId), eq(sharedReports.raiseInvestorId, raiseInvestorId)))
    .orderBy(desc(sharedReports.createdAt));
  const stats = await viewStats(rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, views: stats.get(r.id)?.views ?? 0, lastViewedAt: stats.get(r.id)?.lastViewedAt ?? null }));
}
