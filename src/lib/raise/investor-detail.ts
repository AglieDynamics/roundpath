import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { deckLinks, deckLinkViews, decks, outreach, raiseInvestors, raiseStageEvents, rounds, user } from "@/db/schema";
import { isoDate } from "@/lib/format";
import { linkStats, pagesViewed, type LinkStats } from "./links-rules";

export type InvestorRecord = typeof raiseInvestors.$inferSelect & { currency: string; roundName: string };

/** One card on the workspace's board, with its round's currency. Null when not in this workspace. */
export async function loadInvestor(workspaceId: string, id: string): Promise<InvestorRecord | null> {
  const [row] = await getDb()
    .select({ investor: raiseInvestors, currency: rounds.currency, roundName: rounds.name })
    .from(raiseInvestors)
    .innerJoin(rounds, eq(rounds.id, raiseInvestors.roundId))
    .where(and(eq(raiseInvestors.id, id), eq(raiseInvestors.workspaceId, workspaceId)))
    .limit(1);
  return row ? { ...row.investor, currency: row.currency, roundName: row.roundName } : null;
}

export type OutreachEntry = {
  id: string;
  kind: (typeof outreach.$inferSelect)["kind"];
  /** Calendar day it happened (YYYY-MM-DD), so server and browser render the same date. */
  occurredOn: string;
  summary: string;
  direction: string | null;
  source: (typeof outreach.$inferSelect)["source"];
  authorName: string | null;
};

/** Outreach with one investor, newest first. */
export async function loadOutreach(workspaceId: string, raiseInvestorId: string): Promise<OutreachEntry[]> {
  const rows = await getDb()
    .select({
      id: outreach.id,
      kind: outreach.kind,
      occurredAt: outreach.occurredAt,
      summary: outreach.summary,
      direction: outreach.direction,
      source: outreach.source,
      authorName: user.name,
    })
    .from(outreach)
    .leftJoin(user, eq(user.id, outreach.createdBy))
    .where(and(eq(outreach.workspaceId, workspaceId), eq(outreach.raiseInvestorId, raiseInvestorId)))
    .orderBy(desc(outreach.occurredAt), desc(outreach.createdAt));
  return rows.map(({ occurredAt, ...r }) => ({ ...r, occurredOn: isoDate(occurredAt) }));
}

export type StageEvent = typeof raiseStageEvents.$inferSelect;

/** Stage history, newest first. The card has already been checked against the workspace. */
export async function loadStageEvents(raiseInvestorId: string): Promise<StageEvent[]> {
  return getDb()
    .select()
    .from(raiseStageEvents)
    .where(eq(raiseStageEvents.raiseInvestorId, raiseInvestorId))
    .orderBy(desc(raiseStageEvents.at));
}

export type DeckLinkActivity = {
  id: string;
  recipientLabel: string;
  deckLabel: string;
  deckVersion: number;
  createdAt: Date;
  expiresAt: Date | null;
  revokedAt: Date | null;
  stats: LinkStats;
};

export type DeckViewSession = {
  id: string;
  linkId: string;
  viewerEmail: string | null;
  startedAt: Date;
  totalMs: number;
  pagesViewed: number;
  downloaded: boolean;
};

const RECENT_SESSIONS = 20;

/**
 * Tracked deck links sent to this investor, with the same per-link stats the Decks page shows
 * (links-rules), and the latest viewing sessions across them.
 */
export async function loadDeckActivity(
  workspaceId: string,
  raiseInvestorId: string,
): Promise<{ links: DeckLinkActivity[]; sessions: DeckViewSession[] }> {
  const db = getDb();
  const links = await db
    .select({
      id: deckLinks.id,
      recipientLabel: deckLinks.recipientLabel,
      deckLabel: decks.label,
      deckVersion: decks.version,
      createdAt: deckLinks.createdAt,
      expiresAt: deckLinks.expiresAt,
      revokedAt: deckLinks.revokedAt,
    })
    .from(deckLinks)
    .innerJoin(decks, eq(decks.id, deckLinks.deckId))
    .where(and(eq(deckLinks.workspaceId, workspaceId), eq(deckLinks.raiseInvestorId, raiseInvestorId)))
    .orderBy(desc(deckLinks.createdAt));
  if (links.length === 0) return { links: [], sessions: [] };

  const views = await db
    .select({
      id: deckLinkViews.id,
      linkId: deckLinkViews.linkId,
      viewerEmail: deckLinkViews.viewerEmail,
      startedAt: deckLinkViews.startedAt,
      lastSeenAt: deckLinkViews.lastSeenAt,
      totalMs: deckLinkViews.totalMs,
      pageMs: deckLinkViews.pageMs,
      downloaded: deckLinkViews.downloaded,
    })
    .from(deckLinkViews)
    .where(inArray(deckLinkViews.linkId, links.map((l) => l.id)))
    .orderBy(desc(deckLinkViews.startedAt));
  const byLink = Map.groupBy(views, (v) => v.linkId);
  return {
    links: links.map((l) => ({ ...l, stats: linkStats(byLink.get(l.id) ?? []) })),
    sessions: views.slice(0, RECENT_SESSIONS).map((v) => ({
      id: v.id,
      linkId: v.linkId,
      viewerEmail: v.viewerEmail,
      startedAt: v.startedAt,
      totalMs: v.totalMs,
      pagesViewed: pagesViewed(v.pageMs),
      downloaded: v.downloaded,
    })),
  };
}
