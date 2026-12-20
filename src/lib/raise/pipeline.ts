import "server-only";
import { and, asc, count, desc, eq, exists, gte, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { deckLinks, deckLinkViews, investors, raiseInvestors, raiseStageEvents, shortlistItems } from "@/db/schema";
import { canUse } from "@/lib/entitlements";
import { hasRole, type WorkspaceContext } from "@/lib/session";
import { isoDate } from "@/lib/format";
import type { RaiseStage } from "@/lib/taxonomy";
import { summariseRound, type RoundSummary, type StageTransition } from "./metrics";
import { listTasks, type TaskItem } from "./tasks";

/** Members with full Raise CRM access can change the board; viewers and read-only workspaces can't. */
export function canEditRaise(ctx: WorkspaceContext): boolean {
  return canUse(ctx.access, "raise_crm") && hasRole(ctx, "member");
}

export type BoardCard = {
  id: string;
  investorId: string | null;
  name: string;
  investorType: string | null;
  location: string | null;
  stage: RaiseStage;
  matchScore: number | null;
  amountTargeted: number | null;
  amountCommitted: number | null;
  nextStep: string | null;
  dueDate: string | null;
  contactName: string | null;
  warmIntroPath: string | null;
  firstContactAt: Date | null;
  firstReplyAt: Date | null;
  stageChangedAt: Date;
  /** A tracked deck link has been created for this investor (see Decks and links). */
  hasDeckLink: boolean;
};

/** The round's board, in column order. */
export async function loadBoardCards(workspaceId: string, roundId: string): Promise<BoardCard[]> {
  const db = getDb();
  const deckLinkSent = db
    .select({ one: sql`1` })
    .from(deckLinks)
    .where(and(eq(deckLinks.raiseInvestorId, raiseInvestors.id), eq(deckLinks.workspaceId, raiseInvestors.workspaceId)));
  return db
    .select({
      id: raiseInvestors.id,
      investorId: raiseInvestors.investorId,
      name: raiseInvestors.name,
      investorType: raiseInvestors.investorType,
      location: raiseInvestors.location,
      stage: raiseInvestors.stage,
      matchScore: raiseInvestors.matchScore,
      amountTargeted: raiseInvestors.amountTargeted,
      amountCommitted: raiseInvestors.amountCommitted,
      nextStep: raiseInvestors.nextStep,
      dueDate: raiseInvestors.dueDate,
      contactName: raiseInvestors.contactName,
      warmIntroPath: raiseInvestors.warmIntroPath,
      firstContactAt: raiseInvestors.firstContactAt,
      firstReplyAt: raiseInvestors.firstReplyAt,
      stageChangedAt: raiseInvestors.stageChangedAt,
      hasDeckLink: sql<boolean>`${exists(deckLinkSent)}`,
    })
    .from(raiseInvestors)
    .where(and(eq(raiseInvestors.workspaceId, workspaceId), eq(raiseInvestors.roundId, roundId)))
    .orderBy(asc(raiseInvestors.position), asc(raiseInvestors.createdAt));
}

/** Stage history per card for the round, oldest first. */
export async function loadStageHistory(workspaceId: string, roundId: string): Promise<Map<string, StageTransition[]>> {
  const rows = await getDb()
    .select({ id: raiseStageEvents.raiseInvestorId, fromStage: raiseStageEvents.fromStage, toStage: raiseStageEvents.toStage })
    .from(raiseStageEvents)
    .innerJoin(raiseInvestors, eq(raiseInvestors.id, raiseStageEvents.raiseInvestorId))
    .where(and(eq(raiseInvestors.workspaceId, workspaceId), eq(raiseInvestors.roundId, roundId)))
    .orderBy(asc(raiseStageEvents.at));
  const history = new Map<string, StageTransition[]>();
  for (const r of rows) {
    const list = history.get(r.id) ?? [];
    list.push({ fromStage: r.fromStage, toStage: r.toStage });
    history.set(r.id, list);
  }
  return history;
}

export type RecentDeckView = {
  id: string;
  startedAt: Date;
  totalMs: number;
  viewerEmail: string | null;
  recipientLabel: string;
  raiseInvestorId: string | null;
  investorName: string | null;
};

/** Deck views on the workspace's tracked links since a moment: the count and the latest few. */
export async function loadDeckViewsSince(
  workspaceId: string,
  since: Date,
  limit: number,
): Promise<{ count: number; recent: RecentDeckView[] }> {
  const db = getDb();
  const scope = and(eq(deckLinks.workspaceId, workspaceId), gte(deckLinkViews.startedAt, since));
  const [[total], recent] = await Promise.all([
    db.select({ n: count() }).from(deckLinkViews).innerJoin(deckLinks, eq(deckLinks.id, deckLinkViews.linkId)).where(scope),
    db
      .select({
        id: deckLinkViews.id,
        startedAt: deckLinkViews.startedAt,
        totalMs: deckLinkViews.totalMs,
        viewerEmail: deckLinkViews.viewerEmail,
        recipientLabel: deckLinks.recipientLabel,
        raiseInvestorId: deckLinks.raiseInvestorId,
        investorName: raiseInvestors.name,
      })
      .from(deckLinkViews)
      .innerJoin(deckLinks, eq(deckLinks.id, deckLinkViews.linkId))
      .leftJoin(raiseInvestors, and(eq(raiseInvestors.id, deckLinks.raiseInvestorId), eq(raiseInvestors.workspaceId, workspaceId)))
      .where(scope)
      .orderBy(desc(deckLinkViews.startedAt))
      .limit(limit),
  ]);
  return { count: total?.n ?? 0, recent };
}

export type ShortlistCandidate = {
  investorId: string;
  name: string;
  type: string;
  location: string | null;
  onBoard: boolean;
};

/** The person's shortlist, marking investors already on the round's board. */
export async function loadShortlist(userId: string, roundId: string): Promise<ShortlistCandidate[]> {
  return getDb()
    .select({
      investorId: investors.id,
      name: investors.name,
      type: investors.type,
      location: investors.location,
      onBoard: sql<boolean>`${raiseInvestors.id} is not null`,
    })
    .from(shortlistItems)
    .innerJoin(investors, eq(investors.id, shortlistItems.investorId))
    .leftJoin(raiseInvestors, and(eq(raiseInvestors.roundId, roundId), eq(raiseInvestors.investorId, investors.id)))
    .where(eq(shortlistItems.userId, userId))
    .orderBy(desc(shortlistItems.createdAt));
}

const DAY_MS = 86_400_000;

/** Everything the Raise home shows for the open round, with today's date as YYYY-MM-DD. */
export async function loadRaiseHome(
  ctx: WorkspaceContext,
  round: { id: string; targetAmount: number | null },
): Promise<{
  today: string;
  cards: BoardCard[];
  summary: RoundSummary;
  tasksDue: TaskItem[];
  deckViews: { count: number; recent: RecentDeckView[] };
  shortlist: ShortlistCandidate[];
}> {
  const workspaceId = ctx.workspace.id;
  const now = Date.now();
  const today = isoDate(new Date(now));
  const [cards, history, tasksDue, deckViews, shortlist] = await Promise.all([
    loadBoardCards(workspaceId, round.id),
    loadStageHistory(workspaceId, round.id),
    listTasks(workspaceId, { status: "open", dueBy: isoDate(new Date(now + 7 * DAY_MS)), limit: 6 }),
    loadDeckViewsSince(workspaceId, new Date(now - 7 * DAY_MS), 5),
    loadShortlist(ctx.user.id, round.id),
  ]);
  const summary = summariseRound({ target: round.targetAmount, cards, history, today });
  return { today, cards, summary, tasksDue, deckViews, shortlist };
}
