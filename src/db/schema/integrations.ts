import { sql } from "drizzle-orm";
import { index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { createdAt, id, updatedAt } from "./columns";
import { workspaces } from "./core";
import { integrationProvider, integrationStatus } from "./enums";

/**
 * An outside account connected to a workspace: a person's Gmail or Outlook mailbox (outreach
 * sync into the raise board) or the workspace's HubSpot portal (deal sync). Tokens are stored
 * encrypted with APP_ENCRYPTION_KEY and never leave the server.
 */
export const integrationConnections = pgTable(
  "integration_connections",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    /** Who connected it; for a mailbox, whose mail is read. */
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    provider: integrationProvider("provider").notNull(),
    /** The connected account as the provider names it (mailbox address, HubSpot portal id). */
    accountId: text("account_id").notNull(),
    accountLabel: text("account_label"),
    /**
     * Mailboxes only: the investor contact addresses the mailbox owner confirmed for logging.
     * Sync matches only these, so a teammate can't point the mailbox at someone else.
     */
    matchAddresses: text("match_addresses").array().notNull().default([]),
    scopes: text("scopes").array().notNull().default([]),
    accessTokenEnc: text("access_token_enc").notNull(),
    refreshTokenEnc: text("refresh_token_enc"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    status: integrationStatus("status").notNull().default("active"),
    /** Why the last sync failed, in words the user can act on. */
    lastError: text("last_error"),
    /** Provider-specific position for incremental sync (history id, delta link, timestamps). */
    syncCursor: jsonb("sync_cursor").$type<Record<string, string>>(),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("integration_connections_owner_idx").on(t.workspaceId, t.userId, t.provider),
    // One mailbox per person per workspace, whichever provider it is with.
    uniqueIndex("integration_connections_mailbox_idx")
      .on(t.workspaceId, t.userId)
      .where(sql`${t.provider} in ('google', 'microsoft')`),
    // A workspace has one HubSpot portal, whoever connected it.
    uniqueIndex("integration_connections_hubspot_idx").on(t.workspaceId).where(sql`${t.provider} = 'hubspot'`),
  ],
);

/** Which RoundPath record a provider record mirrors, so a sync updates instead of duplicating. */
export const integrationRecords = pgTable(
  "integration_records",
  {
    id: id(),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => integrationConnections.id, { onDelete: "cascade" }),
    /** e.g. "deal", "portfolio_company", "application". */
    localType: text("local_type").notNull(),
    localId: text("local_id").notNull(),
    /** e.g. "deal", "company", "contact". */
    remoteType: text("remote_type").notNull(),
    remoteId: text("remote_id").notNull(),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("integration_records_local_idx").on(t.connectionId, t.localType, t.localId, t.remoteType),
    index("integration_records_remote_idx").on(t.connectionId, t.remoteType, t.remoteId),
  ],
);
