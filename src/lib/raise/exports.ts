import "server-only";
import { and, asc, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import {
  companies,
  deckLinks,
  deckLinkViews,
  decks,
  outreach,
  raiseInvestors,
  rounds,
  tasks,
  user,
} from "@/db/schema";
import { RAISE_STAGE_LABEL } from "@/lib/taxonomy";
import { currentRound } from "./add-investors";
import { toCsv } from "./csv";
import { versionLabel } from "./decks-rules";
import type { CsvDataset } from "./export-datasets";
import { pagesViewed } from "./links-rules";
import { summariseRound, type RoundSummary } from "./metrics";
import { OUTREACH_KIND_LABEL } from "./outreach-kinds";
import { loadBoardCards, loadStageHistory, type BoardCard } from "./pipeline";
import { isMeetingOrLater } from "./stage-rules";
import { SUBMISSION_CHANNEL_LABEL, SUBMISSION_STATUS_LABEL } from "./submission-rules";
import { listSubmissions } from "./submissions";
import { RAISE_INVESTOR_TASK } from "./tasks";

const iso = (d: Date | null) => (d ? d.toISOString() : null);

async function pipelineCsv(workspaceId: string): Promise<string> {
  const rows = await getDb()
    .select({ investor: raiseInvestors, roundName: rounds.name, currency: rounds.currency })
    .from(raiseInvestors)
    .innerJoin(rounds, eq(rounds.id, raiseInvestors.roundId))
    .where(eq(raiseInvestors.workspaceId, workspaceId))
    .orderBy(asc(rounds.createdAt), asc(raiseInvestors.stage), asc(raiseInvestors.position));
  return toCsv(
    [
      "Round", "Investor", "Directory id", "Type", "Location", "Website", "Stage", "Match score", "Contact name",
      "Contact email", "Warm intro path", "Amount targeted", "Amount committed", "Currency", "Next step", "Due date",
      "Pass reason", "Notes", "First contact", "First reply", "Stage changed", "Added",
    ],
    rows.map(({ investor: i, roundName, currency }) => [
      roundName, i.name, i.investorId, i.investorType, i.location, i.website, RAISE_STAGE_LABEL[i.stage], i.matchScore,
      i.contactName, i.contactEmail, i.warmIntroPath, i.amountTargeted, i.amountCommitted, currency, i.nextStep, i.dueDate,
      i.passReason, i.notes, iso(i.firstContactAt), iso(i.firstReplyAt), iso(i.stageChangedAt), iso(i.createdAt),
    ]),
  );
}

async function outreachCsv(workspaceId: string): Promise<string> {
  const rows = await getDb()
    .select({
      occurredAt: outreach.occurredAt,
      investor: raiseInvestors.name,
      kind: outreach.kind,
      direction: outreach.direction,
      summary: outreach.summary,
      source: outreach.source,
      author: user.name,
    })
    .from(outreach)
    .innerJoin(raiseInvestors, eq(raiseInvestors.id, outreach.raiseInvestorId))
    .leftJoin(user, eq(user.id, outreach.createdBy))
    .where(eq(outreach.workspaceId, workspaceId))
    .orderBy(desc(outreach.occurredAt));
  return toCsv(
    ["Date", "Investor", "Kind", "Direction", "Summary", "Source", "Logged by"],
    rows.map((r) => [iso(r.occurredAt), r.investor, OUTREACH_KIND_LABEL[r.kind], r.direction, r.summary, r.source, r.author]),
  );
}

async function tasksCsv(workspaceId: string): Promise<string> {
  const rows = await getDb()
    .select({
      title: tasks.title,
      dueDate: tasks.dueDate,
      doneAt: tasks.doneAt,
      investor: raiseInvestors.name,
      assignee: user.name,
      createdAt: tasks.createdAt,
    })
    .from(tasks)
    .leftJoin(
      raiseInvestors,
      and(eq(tasks.relatedType, RAISE_INVESTOR_TASK), eq(raiseInvestors.id, tasks.relatedId), eq(raiseInvestors.workspaceId, workspaceId)),
    )
    .leftJoin(user, eq(user.id, tasks.assigneeId))
    .where(eq(tasks.workspaceId, workspaceId))
    .orderBy(asc(tasks.createdAt));
  return toCsv(
    ["Task", "Due date", "Status", "Done at", "Investor", "Assignee", "Created"],
    rows.map((r) => [r.title, r.dueDate, r.doneAt ? "Done" : "Open", iso(r.doneAt), r.investor, r.assignee, iso(r.createdAt)]),
  );
}

async function submissionsCsv(workspaceId: string): Promise<string> {
  const rows = await listSubmissions(workspaceId);
  return toCsv(
    ["Target", "Channel", "Submitted on", "Status", "Responded on", "Decision", "Reason", "Investor", "Deck", "Notes"],
    rows.map((s) => [
      s.target, SUBMISSION_CHANNEL_LABEL[s.channel], s.submittedOn, SUBMISSION_STATUS_LABEL[s.status], s.respondedOn,
      s.decision, s.reason, s.investorName, s.deckLabel && s.deckVersion !== null ? `${s.deckLabel} ${versionLabel(s.deckVersion)}` : null,
      s.notes,
    ]),
  );
}

async function deckViewsCsv(workspaceId: string): Promise<string> {
  const rows = await getDb()
    .select({
      startedAt: deckLinkViews.startedAt,
      lastSeenAt: deckLinkViews.lastSeenAt,
      recipient: deckLinks.recipientLabel,
      investor: raiseInvestors.name,
      deckLabel: decks.label,
      deckVersion: decks.version,
      viewerEmail: deckLinkViews.viewerEmail,
      totalMs: deckLinkViews.totalMs,
      pageMs: deckLinkViews.pageMs,
      downloaded: deckLinkViews.downloaded,
    })
    .from(deckLinkViews)
    .innerJoin(deckLinks, eq(deckLinks.id, deckLinkViews.linkId))
    .innerJoin(decks, eq(decks.id, deckLinks.deckId))
    .leftJoin(raiseInvestors, and(eq(raiseInvestors.id, deckLinks.raiseInvestorId), eq(raiseInvestors.workspaceId, workspaceId)))
    .where(eq(deckLinks.workspaceId, workspaceId))
    .orderBy(desc(deckLinkViews.startedAt));
  return toCsv(
    ["Started", "Last seen", "Recipient", "Investor", "Deck", "Viewer email", "Seconds viewed", "Pages viewed", "Downloaded"],
    rows.map((r) => [
      iso(r.startedAt), iso(r.lastSeenAt), r.recipient, r.investor, `${r.deckLabel} ${versionLabel(r.deckVersion)}`, r.viewerEmail,
      Math.round(r.totalMs / 1000), pagesViewed(r.pageMs), r.downloaded,
    ]),
  );
}

const CSV_BUILDERS: Record<CsvDataset, (workspaceId: string) => Promise<string>> = {
  "pipeline.csv": pipelineCsv,
  "outreach.csv": outreachCsv,
  "tasks.csv": tasksCsv,
  "submissions.csv": submissionsCsv,
  "deck-views.csv": deckViewsCsv,
};

/** A CSV export of the workspace's Raise CRM data. Every query is scoped to the workspace. */
export function buildCsvExport(workspaceId: string, dataset: CsvDataset): Promise<string> {
  return CSV_BUILDERS[dataset](workspaceId);
}

export type RoundReport = {
  companyName: string;
  roundName: string;
  currency: string;
  targetClose: string | null;
  generatedOn: string;
  summary: RoundSummary;
  committed: BoardCard[];
  engaged: BoardCard[];
};

/** Data for the board-ready round report. Null when the workspace has no open round. */
export async function loadRoundReport(workspaceId: string, today: string): Promise<RoundReport | null> {
  const round = await currentRound(workspaceId);
  if (!round) return null;
  const db = getDb();
  const [[company], cards, history] = await Promise.all([
    db.select({ name: companies.name }).from(companies).where(eq(companies.workspaceId, workspaceId)).limit(1),
    loadBoardCards(workspaceId, round.id),
    loadStageHistory(workspaceId, round.id),
  ]);
  const byAmount = (a: BoardCard, b: BoardCard) => (b.amountCommitted ?? b.amountTargeted ?? 0) - (a.amountCommitted ?? a.amountTargeted ?? 0);
  return {
    companyName: company?.name ?? round.name,
    roundName: round.name,
    currency: round.currency,
    targetClose: round.targetClose,
    generatedOn: today,
    summary: summariseRound({ target: round.targetAmount, cards, history, today }),
    committed: cards.filter((c) => c.stage === "committed").sort(byAmount),
    engaged: cards.filter((c) => isMeetingOrLater(c.stage) && c.stage !== "committed").sort(byAmount),
  };
}
