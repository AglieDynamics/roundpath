import "server-only";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import type { z } from "zod";
import { getDb } from "@/db";
import { integrationConnections, outreach, raiseInvestors, subscriptions, workspaceMembers, workspaces } from "@/db/schema";
import { canUse, computeAccess } from "@/lib/entitlements";
import { gmailHistoryPage, gmailMessage, gmailMessagePage, gmailProfile } from "@/lib/integrations/google";
import { graphDeltaPage } from "@/lib/integrations/microsoft";
import {
  advanceCursor,
  mailboxColumns,
  MailboxGone,
  markNeedsReconnect,
  recordSyncProblem,
  recordSyncSuccess,
  removeDepartedMailbox,
  tokenSession,
  type MailboxConnection,
  type TokenSession,
} from "./connections";
import { MAIL_CLIENTS } from "./clients";
import { needsReconnect, ProviderError, syncErrorMessage } from "./errors";
import { addedMessageIds, gmailCursorSchema, mapGmailMessage, type GmailCursor, type GmailHistoryList, type GmailMessageList } from "./gmail";
import { graphCursorSchema, initialDeltaUrl, mapGraphMessage, OUTLOOK_FOLDERS, type GraphCursor, type GraphDeltaPage } from "./graph";
import { indexContacts, matchMessage, type ContactIndex, type MailMessage } from "./match";
import { MAIL_PROVIDERS, MAILBOX_LABEL, OUTREACH_SOURCE } from "./providers";
import { enqueueMailSync, enqueueMailSyncContinuation } from "./sync-queue";

/**
 * Mailbox sync: logs emails with raise board investors as outreach, for the contact addresses
 * the mailbox's owner confirmed. Each run reads a bounded number of messages from where the
 * last one stopped (Gmail history, Graph delta), inserts one outreach row per message and
 * matched investor, and moves the stored cursor forward page by page, so a crash or a retry
 * repeats at most one page and the unique (workspace, source, external id, investor) index
 * drops the repeats. A first sync looks back 90 days.
 */

export const LOOKBACK_DAYS = 90;
/** Gmail messages read per run (each is one metadata request). */
const GMAIL_MESSAGES_PER_RUN = 300;
const GMAIL_PAGE_SIZE = 100;
/** Metadata requests in flight at once, well inside Gmail's per-user rate limit. */
const GMAIL_PARALLEL = 10;
/** Graph pages (of 50) read per folder per run. */
const GRAPH_PAGES_PER_FOLDER = 6;

const subscriptionState = {
  plan: subscriptions.plan,
  status: subscriptions.status,
  seats: subscriptions.seats,
  trialPlan: subscriptions.trialPlan,
  trialEndsAt: subscriptions.trialEndsAt,
  trialUsedAt: subscriptions.trialUsedAt,
  readOnlyPlan: subscriptions.readOnlyPlan,
  readOnlyUntil: subscriptions.readOnlyUntil,
  cancelAtPeriodEnd: subscriptions.cancelAtPeriodEnd,
  currentPeriodEnd: subscriptions.currentPeriodEnd,
};

/** A run lost the cursor to another run of the same mailbox, which carries on instead. */
class CursorTaken extends Error {
  constructor() {
    super("Another sync of this mailbox moved ahead");
    this.name = "CursorTaken";
  }
}

type StoredCursor = Record<string, string>;

type SyncContext = {
  connection: MailboxConnection;
  contacts: ContactIndex;
  session: TokenSession;
  cursor: StoredCursor | null;
};

/** The cursor as stored on the connection: string values, no empty keys. */
function stored(cursor: Partial<StoredCursor>): StoredCursor {
  const out: StoredCursor = {};
  for (const [key, value] of Object.entries(cursor)) if (value !== undefined) out[key] = value;
  return out;
}

/** Moves the cursor, or stops this run if another run of the same mailbox got there first. */
async function checkpoint(sync: SyncContext, next: Partial<StoredCursor> | null): Promise<void> {
  const value = next === null ? null : stored(next);
  if (!(await advanceCursor(sync.connection.id, sync.cursor, value))) throw new CursorTaken();
  sync.cursor = value;
}

async function logMessages(sync: SyncContext, messages: readonly (MailMessage | null)[]): Promise<void> {
  const { connection, contacts } = sync;
  const rows = messages.flatMap((message) =>
    message
      ? matchMessage(message, contacts, connection.address).map((match) => ({
          workspaceId: connection.workspaceId,
          raiseInvestorId: match.raiseInvestorId,
          kind: "email" as const,
          occurredAt: message.occurredAt,
          summary: message.subject,
          direction: match.direction,
          source: OUTREACH_SOURCE[connection.provider],
          externalId: message.externalId,
          createdBy: connection.userId,
        }))
      : [],
  );
  if (rows.length === 0) return;
  // One row per message and investor: a message to several investors on the board shows on each
  // card, and the unique index drops a row a retried page inserts again.
  await getDb()
    .insert(outreach)
    .values(rows)
    .onConflictDoNothing({ target: [outreach.workspaceId, outreach.source, outreach.externalId, outreach.raiseInvestorId] });
}

async function gmailMessages(sync: SyncContext, ids: readonly string[]): Promise<(MailMessage | null)[]> {
  const out: (MailMessage | null)[] = [];
  for (let i = 0; i < ids.length; i += GMAIL_PARALLEL) {
    const batch = ids.slice(i, i + GMAIL_PARALLEL);
    const fetched = await Promise.all(batch.map((id) => sync.session.run((token) => gmailMessage(token, id))));
    out.push(...fetched.map((message) => (message ? mapGmailMessage(message) : null)));
  }
  return out;
}

function lookbackStart(now: Date): Date {
  return new Date(now.getTime() - LOOKBACK_DAYS * 86_400_000);
}

/** The stored cursor in this provider's shape; null (start over) when there is none or it isn't one. */
function parseCursor<T>(schema: z.ZodType<T>, value: StoredCursor | null): T | null {
  if (value === null) return null;
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Reads Gmail from the cursor; true when it stopped at the per-run limit with more to read. */
async function syncGmail(sync: SyncContext): Promise<boolean> {
  let cursor: GmailCursor | null = parseCursor(gmailCursorSchema, sync.cursor);
  if (!cursor) {
    // Note the history id before walking back, so mail that arrives meanwhile is read from history later.
    const profile = await sync.session.run((token) => gmailProfile(token));
    // With no confirmed investor addresses nothing can match, so there is nothing to walk back through.
    cursor =
      sync.contacts.size === 0
        ? { phase: "history", historyId: profile.historyId }
        : { phase: "backfill", historyId: profile.historyId, since: lookbackStart(new Date()).toISOString() };
    await checkpoint(sync, cursor);
  }

  let budget = GMAIL_MESSAGES_PER_RUN;
  while (budget > 0) {
    const current: GmailCursor = cursor;
    if (current.phase === "backfill") {
      const page: GmailMessageList = await sync.session.run((token) =>
        gmailMessagePage(token, { pageToken: current.pageToken, maxResults: GMAIL_PAGE_SIZE }),
      );
      const ids = (page.messages ?? []).map((m) => m.id);
      const since = new Date(current.since);
      const messages = await gmailMessages(sync, ids);
      await logMessages(sync, messages.map((m) => (m && m.occurredAt >= since ? m : null)));
      budget -= ids.length;
      // Newest first: once a page reaches back past the window, the backfill is done.
      const reachedStart = messages.some((m) => m !== null && m.occurredAt < since);
      cursor =
        page.nextPageToken && !reachedStart
          ? { ...current, pageToken: page.nextPageToken }
          : { phase: "history", historyId: current.historyId };
    } else {
      let page: GmailHistoryList;
      try {
        page = await sync.session.run((token) =>
          gmailHistoryPage(token, { startHistoryId: current.historyId, pageToken: current.pageToken, maxResults: GMAIL_PAGE_SIZE }),
        );
      } catch (error) {
        // Gmail keeps about a week of history: an older id starts the sync over.
        if (error instanceof ProviderError && error.failure === "not_found") {
          await checkpoint(sync, null);
          return true;
        }
        throw error;
      }
      // With no confirmed investor addresses nothing can match, so the messages aren't read.
      const ids = sync.contacts.size === 0 ? [] : addedMessageIds(page);
      await logMessages(sync, await gmailMessages(sync, ids));
      budget -= Math.max(ids.length, 1);
      if (!page.nextPageToken) {
        await checkpoint(sync, { phase: "history", historyId: page.historyId });
        return false;
      }
      cursor = { phase: "history", historyId: current.historyId, pageToken: page.nextPageToken };
    }
    await checkpoint(sync, cursor);
  }
  return true;
}

/** Reads Outlook's Inbox and Sent Items from the cursor; true when either stopped at the per-run limit. */
async function syncOutlook(sync: SyncContext): Promise<boolean> {
  const cursor: GraphCursor = parseCursor(graphCursorSchema, sync.cursor) ?? {};
  const since = lookbackStart(new Date());
  let more = false;
  for (const folder of OUTLOOK_FOLDERS) {
    let url = cursor[folder] ?? initialDeltaUrl(folder, since);
    let done = false;
    for (let pages = 0; pages < GRAPH_PAGES_PER_FOLDER && !done; pages++) {
      const pageUrl = url;
      let page: GraphDeltaPage;
      try {
        page = await sync.session.run((token) => graphDeltaPage(token, pageUrl));
      } catch (error) {
        // An expired delta token: read the folder again from the start of the window.
        if (error instanceof ProviderError && error.failure === "gone") {
          url = initialDeltaUrl(folder, since);
          continue;
        }
        throw error;
      }
      await logMessages(sync, page.value.map((item) => mapGraphMessage(item, folder)));
      const nextLink = page["@odata.nextLink"];
      const deltaLink = page["@odata.deltaLink"];
      url = nextLink ?? deltaLink ?? url;
      done = !nextLink;
      cursor[folder] = url;
      await checkpoint(sync, cursor);
    }
    if (!done) more = true;
  }
  return more;
}

async function loadConnection(connectionId: string) {
  const [row] = await getDb()
    .select({
      connection: mailboxColumns,
      kind: workspaces.kind,
      memberRole: workspaceMembers.role,
      subscription: subscriptionState,
    })
    .from(integrationConnections)
    .innerJoin(workspaces, eq(workspaces.id, integrationConnections.workspaceId))
    .leftJoin(
      workspaceMembers,
      and(eq(workspaceMembers.workspaceId, integrationConnections.workspaceId), eq(workspaceMembers.userId, integrationConnections.userId)),
    )
    .leftJoin(subscriptions, eq(subscriptions.workspaceId, integrationConnections.workspaceId))
    .where(and(eq(integrationConnections.id, connectionId), inArray(integrationConnections.provider, [...MAIL_PROVIDERS])))
    .limit(1);
  return row ?? null;
}

/** The board's investors whose contact address the mailbox's owner confirmed. */
async function loadContacts(connection: MailboxConnection): Promise<ContactIndex> {
  if (connection.matchAddresses.length === 0) return new Map();
  const rows = await getDb()
    .select({ id: raiseInvestors.id, contactEmail: raiseInvestors.contactEmail })
    .from(raiseInvestors)
    .where(and(eq(raiseInvestors.workspaceId, connection.workspaceId), isNotNull(raiseInvestors.contactEmail)));
  return indexContacts(rows, connection.matchAddresses);
}

/** One run of the "mail.sync" job for a connection. */
export async function syncMailbox(connectionId: string): Promise<void> {
  const row = await loadConnection(connectionId);
  if (!row || row.connection.status !== "active") return;
  const provider = row.connection.provider;
  if (provider === "hubspot") return;
  const connection: MailboxConnection = { ...row.connection, provider };
  if (!row.memberRole) {
    await removeDepartedMailbox(connection);
    return;
  }
  // A lapsed or read-only workspace logs nothing; syncing resumes where it stopped once the plan is back.
  if (row.kind !== "founder" || !canUse(computeAccess(row.subscription), "raise_crm")) return;
  const mailbox = MAILBOX_LABEL[provider];
  if (!MAIL_CLIENTS[provider].configured()) {
    await recordSyncProblem(connection.id, `${mailbox} sync is switched off on this server for now. Logged emails stay on the cards.`);
    return;
  }

  const sync: SyncContext = {
    connection,
    contacts: await loadContacts(connection),
    session: tokenSession(connection),
    cursor: connection.syncCursor,
  };
  let more: boolean;
  try {
    more = provider === "google" ? await syncGmail(sync) : await syncOutlook(sync);
  } catch (error) {
    if (error instanceof CursorTaken || error instanceof MailboxGone) return;
    if (!(error instanceof ProviderError)) throw error;
    if (needsReconnect(error.failure)) {
      await markNeedsReconnect(connection.id, syncErrorMessage(error.failure, mailbox));
      return;
    }
    await recordSyncProblem(connection.id, syncErrorMessage(error.failure, mailbox));
    // Thrown again so the job queue retries with backoff.
    throw error;
  }
  await recordSyncSuccess(connection.id);
  if (more) await enqueueMailSyncContinuation(connection.id, sync.cursor);
}

/** The "mail.sync_all" job: queues a sync for every active mailbox (one waiting per connection). */
export async function queueAllMailboxSyncs(): Promise<void> {
  const rows = await getDb()
    .select({ id: integrationConnections.id })
    .from(integrationConnections)
    .where(and(eq(integrationConnections.status, "active"), inArray(integrationConnections.provider, [...MAIL_PROVIDERS])));
  for (const row of rows) await enqueueMailSync(row.id);
}
