import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { deckLinkViews, deckLinks, decks, files, raiseInvestors } from "@/db/schema";
import { env } from "@/lib/env";
import { absoluteUrl } from "@/lib/http";
import { linkStats, type LinkStats } from "@/lib/raise/links-rules";
import type { RaiseStage } from "@/lib/taxonomy";

/** Founder-side reads for decks and tracked links. Every query is scoped to one workspace. */

export type DeckVersion = {
  id: string;
  label: string;
  version: number;
  fileId: string;
  filename: string;
  sizeBytes: number;
  pageCount: number | null;
  createdAt: Date;
};

export async function listDeckVersions(workspaceId: string): Promise<DeckVersion[]> {
  return getDb()
    .select({
      id: decks.id,
      label: decks.label,
      version: decks.version,
      fileId: decks.fileId,
      filename: files.filename,
      sizeBytes: files.sizeBytes,
      pageCount: files.pageCount,
      createdAt: decks.createdAt,
    })
    .from(decks)
    .innerJoin(files, eq(files.id, decks.fileId))
    .where(eq(decks.workspaceId, workspaceId))
    .orderBy(desc(decks.version));
}

export type DeckLinkSummary = {
  id: string;
  deckId: string;
  slug: string;
  url: string;
  recipientLabel: string;
  raiseInvestorId: string | null;
  hasPassword: boolean;
  requireEmail: boolean;
  allowDownload: boolean;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  stats: LinkStats;
};

/** The public URL of a tracked link. */
export function deckLinkUrl(slug: string): string {
  return absoluteUrl(`/d/${slug}`, env.APP_URL);
}

export async function listDeckLinks(workspaceId: string): Promise<DeckLinkSummary[]> {
  const db = getDb();
  const links = await db
    .select()
    .from(deckLinks)
    .where(eq(deckLinks.workspaceId, workspaceId))
    .orderBy(desc(deckLinks.createdAt));
  if (links.length === 0) return [];

  const views = await db
    .select({
      linkId: deckLinkViews.linkId,
      totalMs: deckLinkViews.totalMs,
      lastSeenAt: deckLinkViews.lastSeenAt,
      downloaded: deckLinkViews.downloaded,
    })
    .from(deckLinkViews)
    .where(inArray(deckLinkViews.linkId, links.map((l) => l.id)));
  const byLink = Map.groupBy(views, (v) => v.linkId);

  return links.map((l) => ({
    id: l.id,
    deckId: l.deckId,
    slug: l.slug,
    url: deckLinkUrl(l.slug),
    recipientLabel: l.recipientLabel,
    raiseInvestorId: l.raiseInvestorId,
    hasPassword: l.passwordHash != null,
    requireEmail: l.requireEmail,
    allowDownload: l.allowDownload,
    expiresAt: l.expiresAt,
    revokedAt: l.revokedAt,
    createdAt: l.createdAt,
    stats: linkStats(byLink.get(l.id) ?? []),
  }));
}

export type BoardInvestor = {
  id: string;
  name: string;
  contactName: string | null;
  stage: RaiseStage;
};

/** Investors on the founder's raise board, for picking link recipients and submission targets. */
export async function listBoardInvestors(workspaceId: string): Promise<BoardInvestor[]> {
  return getDb()
    .select({
      id: raiseInvestors.id,
      name: raiseInvestors.name,
      contactName: raiseInvestors.contactName,
      stage: raiseInvestors.stage,
    })
    .from(raiseInvestors)
    .where(eq(raiseInvestors.workspaceId, workspaceId))
    .orderBy(asc(raiseInvestors.name));
}

export type LinkView = {
  id: string;
  viewerEmail: string | null;
  startedAt: Date;
  lastSeenAt: Date;
  totalMs: number;
  pageMs: Record<string, number>;
  downloaded: boolean;
};

export type DeckLinkDetail = Omit<DeckLinkSummary, "stats"> & {
  deck: { id: string; label: string; version: number; pageCount: number | null; fileId: string };
  views: LinkView[];
};

export async function getDeckLinkDetail(workspaceId: string, linkId: string): Promise<DeckLinkDetail | null> {
  const db = getDb();
  const [row] = await db
    .select({ link: deckLinks, deck: decks, pageCount: files.pageCount })
    .from(deckLinks)
    .innerJoin(decks, eq(decks.id, deckLinks.deckId))
    .innerJoin(files, eq(files.id, decks.fileId))
    .where(and(eq(deckLinks.id, linkId), eq(deckLinks.workspaceId, workspaceId)))
    .limit(1);
  if (!row) return null;

  const views = await db
    .select({
      id: deckLinkViews.id,
      viewerEmail: deckLinkViews.viewerEmail,
      startedAt: deckLinkViews.startedAt,
      lastSeenAt: deckLinkViews.lastSeenAt,
      totalMs: deckLinkViews.totalMs,
      pageMs: deckLinkViews.pageMs,
      downloaded: deckLinkViews.downloaded,
    })
    .from(deckLinkViews)
    .where(eq(deckLinkViews.linkId, linkId))
    .orderBy(desc(deckLinkViews.startedAt));

  const { link, deck } = row;
  return {
    id: link.id,
    deckId: link.deckId,
    slug: link.slug,
    url: deckLinkUrl(link.slug),
    recipientLabel: link.recipientLabel,
    raiseInvestorId: link.raiseInvestorId,
    hasPassword: link.passwordHash != null,
    requireEmail: link.requireEmail,
    allowDownload: link.allowDownload,
    expiresAt: link.expiresAt,
    revokedAt: link.revokedAt,
    createdAt: link.createdAt,
    deck: { id: deck.id, label: deck.label, version: deck.version, pageCount: row.pageCount, fileId: deck.fileId },
    views,
  };
}
