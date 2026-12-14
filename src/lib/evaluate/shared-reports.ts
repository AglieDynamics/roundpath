import "server-only";
import { and, asc, count, desc, eq, gt, inArray, isNull, max, type SQL } from "drizzle-orm";
import { getDb, type Tx } from "@/db";
import { evaluationOrders, raiseInvestors, sharedReports, sharedReportViews, workspaces } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { hmacSha256Hex, randomToken, safeEqual } from "@/lib/crypto";
import { env } from "@/lib/env";
import type { OrderRow } from "./orders";
import { loadReportContent, reportHash } from "./premium-orders";

/**
 * Shared evaluation reports. Two kinds: a released Premium report the founder shares with
 * investors they choose, and the AI scorecard of an inbound application, which the investor's
 * pitch form shares with the founder who applied. Each share is its own tracked link
 * (`/r/{slug}`, a 128-bit random slug) carrying the SHA-256 of the report as released, which
 * `/verify/{id}` recomputes to show the copy was not edited. Nothing is published to anyone
 * not picked, and revoking a link stops it.
 */

const SHARE_SLUG = /^[A-Za-z0-9_-]{22}$/;
/** Views by the same browser closer together than this count once. */
const VIEW_WINDOW_MS = 30 * 60_000;
const SHAREABLE_STATES = ["released", "shared"] as const;

export function isShareSlug(value: string): boolean {
  return SHARE_SLUG.test(value);
}

/**
 * What a link shows: "signed", a released Premium report with the reviewers' signatures, or
 * "ai_scorecard", the AI-only Pro scorecard of an inbound application, which no reviewer
 * checked. Null for anything that can't be shared.
 */
export type SharedReportKind = "signed" | "ai_scorecard";

export function sharedReportKind(order: Pick<OrderRow, "tier" | "source" | "state" | "releasedAt">): SharedReportKind | null {
  if (order.releasedAt === null || !(SHAREABLE_STATES as readonly string[]).includes(order.state)) return null;
  if (order.tier === "premium") return "signed";
  if (order.tier === "pro" && order.source === "inbound_application") return "ai_scorecard";
  return null;
}

/** A released Premium report the founder may share with investors. */
export function isShareable(order: Pick<OrderRow, "tier" | "source" | "state" | "releasedAt">): boolean {
  return sharedReportKind(order) === "signed";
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

/** How often each link was opened and when last, by share id. */
export async function viewStats(shareIds: readonly string[]): Promise<Map<string, { views: number; lastViewedAt: Date | null }>> {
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

// ---------- a link the system makes for one recipient ----------

export type RecipientShare = { id: string; slug: string; created: boolean };

export type RecipientShareRequest = {
  /** Names the recipient outside the raise board, e.g. the founder's email. */
  recipientLabel: string;
  /**
   * Whether a new link may be made, checked in the transaction after the order is locked and
   * only when there is no live link yet; lock what it reads, so its answer holds until commit.
   */
  mayCreate: (tx: Tx) => Promise<boolean>;
  /** Runs inside the transaction that makes the link, so whatever announces it (an email job) exists exactly when the link does. */
  onCreated: (tx: Tx, share: { id: string; slug: string }) => Promise<void>;
};

/**
 * The live link to an order's report for one recipient outside the raise board: made once,
 * then returned as it is (concurrent calls serialise on the order). Made by the system, not a
 * member, and audited. Null when the order's report can't be shared or `mayCreate` refuses.
 */
export async function shareWithRecipient(order: OrderRow, request: RecipientShareRequest): Promise<RecipientShare | null> {
  const { recipientLabel } = request;
  const kind = sharedReportKind(order);
  if (!kind) return null;
  const content = await loadReportContent(order);
  if (!content) return null;
  const contentHash = reportHash(content);

  return getDb().transaction(async (tx): Promise<RecipientShare | null> => {
    const [current] = await tx
      .select({ tier: evaluationOrders.tier, source: evaluationOrders.source, state: evaluationOrders.state, releasedAt: evaluationOrders.releasedAt })
      .from(evaluationOrders)
      .where(and(eq(evaluationOrders.id, order.id), eq(evaluationOrders.workspaceId, order.workspaceId)))
      .for("update");
    if (!current || sharedReportKind(current) !== kind) return null;
    const [live] = await tx
      .select({ id: sharedReports.id, slug: sharedReports.slug })
      .from(sharedReports)
      .where(
        and(
          eq(sharedReports.orderId, order.id),
          eq(sharedReports.workspaceId, order.workspaceId),
          eq(sharedReports.recipientLabel, recipientLabel),
          isNull(sharedReports.raiseInvestorId),
          isNull(sharedReports.revokedAt),
        ),
      )
      .limit(1);
    if (live) return { ...live, created: false };
    if (!(await request.mayCreate(tx))) return null;

    const [share] = await tx
      .insert(sharedReports)
      .values({ orderId: order.id, workspaceId: order.workspaceId, recipientLabel, slug: randomToken(16), contentHash, createdBy: null })
      .returning({ id: sharedReports.id, slug: sharedReports.slug });
    if (!share) throw new Error(`Shared report insert for order ${order.id} returned no row`);
    await recordAudit(
      {
        workspaceId: order.workspaceId,
        actorType: "system",
        action: "shared_report.create",
        targetType: "shared_report",
        targetId: share.id,
        meta: { orderId: order.id, kind, recipientLabel, contentHash },
      },
      tx,
    );
    await request.onCreated(tx, share);
    return { ...share, created: true };
  });
}

// ---------- the public side ----------

export type PublicShare = {
  id: string;
  slug: string;
  kind: SharedReportKind;
  workspaceId: string;
  /** The workspace that shared it: the founder's company, or the investor an application went to. */
  workspaceName: string;
  recipientLabel: string;
  contentHash: string;
  revokedAt: Date | null;
  createdAt: Date;
  order: OrderRow;
};

async function findShare(where: SQL): Promise<PublicShare | null> {
  const [row] = await getDb()
    .select({ share: sharedReports, order: evaluationOrders, workspaceName: workspaces.name })
    .from(sharedReports)
    .innerJoin(evaluationOrders, and(eq(evaluationOrders.id, sharedReports.orderId), eq(evaluationOrders.workspaceId, sharedReports.workspaceId)))
    .innerJoin(workspaces, eq(workspaces.id, sharedReports.workspaceId))
    .where(where)
    .limit(1);
  const kind = row ? sharedReportKind(row.order) : null;
  if (!row || !kind) return null;
  const { share } = row;
  return {
    id: share.id,
    slug: share.slug,
    kind,
    workspaceId: share.workspaceId,
    workspaceName: row.workspaceName,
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
