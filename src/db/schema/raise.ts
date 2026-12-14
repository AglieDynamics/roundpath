import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { amount, createdAt, id, updatedAt } from "./columns";
import { files, workspaces } from "./core";
import { investors } from "./directory";
import {
  companyStage,
  dataRoomFolderKind,
  outreachKind,
  outreachSource,
  raiseStage,
  submissionChannel,
  submissionStatus,
} from "./enums";

/** The founder's company. One per founder workspace. */
export const companies = pgTable("companies", {
  id: id(),
  workspaceId: uuid("workspace_id")
    .notNull()
    .unique()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  domain: text("domain"),
  website: text("website"),
  oneLiner: text("one_liner"),
  stage: companyStage("stage").notNull().default("seed"),
  sectors: text("sectors").array().notNull().default([]),
  country: text("country"),
  teamSize: integer("team_size"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const rounds = pgTable(
  "rounds",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    stage: companyStage("stage").notNull(),
    currency: text("currency").notNull().default("EUR"),
    targetAmount: amount("target_amount"),
    targetClose: date("target_close", { mode: "string" }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("rounds_workspace_idx").on(t.workspaceId)],
);

/** One investor on the founder's raise board. */
export const raiseInvestors = pgTable(
  "raise_investors",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    roundId: uuid("round_id")
      .notNull()
      .references(() => rounds.id, { onDelete: "cascade" }),
    investorId: text("investor_id").references(() => investors.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    investorType: text("investor_type"),
    location: text("location"),
    website: text("website"),
    stage: raiseStage("stage").notNull().default("target"),
    position: integer("position").notNull().default(0),
    matchScore: integer("match_score"),
    /** Match reasons captured when added from Match or Shortlist. */
    matchReasons: jsonb("match_reasons").$type<{ label: string; points: number }[]>(),
    contactName: text("contact_name"),
    contactEmail: text("contact_email"),
    warmIntroPath: text("warm_intro_path"),
    amountTargeted: amount("amount_targeted"),
    amountCommitted: amount("amount_committed"),
    nextStep: text("next_step"),
    dueDate: date("due_date", { mode: "string" }),
    passReason: text("pass_reason"),
    notes: text("notes"),
    stageChangedAt: timestamp("stage_changed_at", { withTimezone: true }).notNull().defaultNow(),
    firstContactAt: timestamp("first_contact_at", { withTimezone: true }),
    firstReplyAt: timestamp("first_reply_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("raise_investors_round_idx").on(t.roundId, t.stage),
    uniqueIndex("raise_investors_round_investor_idx").on(t.roundId, t.investorId),
  ],
);

/** Stage history for conversion and time-in-stage metrics on the round dashboard. */
export const raiseStageEvents = pgTable(
  "raise_stage_events",
  {
    id: id(),
    raiseInvestorId: uuid("raise_investor_id")
      .notNull()
      .references(() => raiseInvestors.id, { onDelete: "cascade" }),
    fromStage: raiseStage("from_stage"),
    toStage: raiseStage("to_stage").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("raise_stage_events_inv_idx").on(t.raiseInvestorId)],
);

/** Emails, calls and meetings per investor. */
export const outreach = pgTable(
  "outreach",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    raiseInvestorId: uuid("raise_investor_id")
      .notNull()
      .references(() => raiseInvestors.id, { onDelete: "cascade" }),
    kind: outreachKind("kind").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    summary: text("summary").notNull(),
    direction: text("direction"),
    source: outreachSource("source").notNull().default("manual"),
    externalId: text("external_id"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    index("outreach_investor_idx").on(t.raiseInvestorId, t.occurredAt),
    // One synced email can involve several investors on the board: one row each.
    uniqueIndex("outreach_external_idx").on(t.workspaceId, t.source, t.externalId, t.raiseInvestorId),
  ],
);

/** Versioned decks. */
export const decks = pgTable(
  "decks",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    version: integer("version").notNull(),
    fileId: uuid("file_id")
      .notNull()
      .references(() => files.id),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("decks_version_idx").on(t.workspaceId, t.version), uniqueIndex("decks_file_idx").on(t.fileId)],
);

/** A tracked deck link, one per recipient. The slug is the bearer capability in the URL. */
export const deckLinks = pgTable(
  "deck_links",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    deckId: uuid("deck_id")
      .notNull()
      .references(() => decks.id, { onDelete: "cascade" }),
    raiseInvestorId: uuid("raise_investor_id").references(() => raiseInvestors.id, {
      onDelete: "set null",
    }),
    recipientLabel: text("recipient_label").notNull(),
    slug: text("slug").notNull().unique(),
    passwordHash: text("password_hash"),
    allowDownload: boolean("allow_download").notNull().default(false),
    requireEmail: boolean("require_email").notNull().default(true),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("deck_links_workspace_idx").on(t.workspaceId), index("deck_links_investor_idx").on(t.raiseInvestorId)],
);

/** One viewing session of a tracked link. pageMs maps page number to milliseconds viewed. */
export const deckLinkViews = pgTable(
  "deck_link_views",
  {
    id: id(),
    linkId: uuid("link_id")
      .notNull()
      .references(() => deckLinks.id, { onDelete: "cascade" }),
    visitorId: text("visitor_id").notNull(),
    viewerEmail: text("viewer_email"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    pageMs: jsonb("page_ms").$type<Record<string, number>>().notNull().default({}),
    totalMs: integer("total_ms").notNull().default(0),
    downloaded: boolean("downloaded").notNull().default(false),
    ip: text("ip"),
    userAgent: text("user_agent"),
  },
  (t) => [
    index("deck_link_views_link_idx").on(t.linkId, t.startedAt),
    index("deck_link_views_visitor_idx").on(t.linkId, t.visitorId, t.lastSeenAt),
  ],
);

/** Submissions to fund portals, accelerators and investor forms. */
export const submissions = pgTable(
  "submissions",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    roundId: uuid("round_id").references(() => rounds.id, { onDelete: "set null" }),
    raiseInvestorId: uuid("raise_investor_id").references(() => raiseInvestors.id, {
      onDelete: "set null",
    }),
    target: text("target").notNull(),
    channel: submissionChannel("channel").notNull(),
    submittedOn: date("submitted_on", { mode: "string" }).notNull(),
    deckId: uuid("deck_id").references(() => decks.id, { onDelete: "set null" }),
    status: submissionStatus("status").notNull().default("submitted"),
    respondedOn: date("responded_on", { mode: "string" }),
    decision: text("decision"),
    reason: text("reason"),
    /** Set when the submission went through an investor's RoundPath pitch form. */
    applicationId: uuid("application_id"),
    reminderSentAt: timestamp("reminder_sent_at", { withTimezone: true }),
    notes: text("notes"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("submissions_workspace_idx").on(t.workspaceId, t.submittedOn)],
);

export const dataRoomFolders = pgTable(
  "data_room_folders",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: dataRoomFolderKind("kind").notNull(),
    position: integer("position").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("dr_folders_workspace_idx").on(t.workspaceId)],
);

export const dataRoomFiles = pgTable(
  "data_room_files",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    folderId: uuid("folder_id")
      .notNull()
      .references(() => dataRoomFolders.id, { onDelete: "cascade" }),
    fileId: uuid("file_id")
      .notNull()
      .references(() => files.id),
    label: text("label").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("dr_files_folder_idx").on(t.folderId)],
);

/** Data room access for one investor: which folders, watermark, expiry, revocation. */
export const dataRoomGrants = pgTable(
  "data_room_grants",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    raiseInvestorId: uuid("raise_investor_id").references(() => raiseInvestors.id, {
      onDelete: "set null",
    }),
    recipientEmail: text("recipient_email").notNull(),
    slug: text("slug").notNull().unique(),
    folderIds: uuid("folder_ids").array().notNull(),
    allowDownload: boolean("allow_download").notNull().default(false),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("dr_grants_workspace_idx").on(t.workspaceId)],
);

/** Every data room view and download, with the verified viewer email. */
export const dataRoomAccessLog = pgTable(
  "data_room_access_log",
  {
    id: id(),
    grantId: uuid("grant_id")
      .notNull()
      .references(() => dataRoomGrants.id, { onDelete: "cascade" }),
    dataRoomFileId: uuid("data_room_file_id")
      .notNull()
      .references(() => dataRoomFiles.id, { onDelete: "cascade" }),
    action: text("action").notNull(),
    viewerEmail: text("viewer_email").notNull(),
    ip: text("ip"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("dr_access_grant_idx").on(t.grantId, t.at)],
);

/** Sourcing: a founder's opt-in listing, visible to signed-in investors while published. */
export const listings = pgTable("listings", {
  workspaceId: uuid("workspace_id")
    .primaryKey()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  oneLiner: text("one_liner").notNull(),
  stage: companyStage("stage").notNull(),
  country: text("country"),
  roundSize: amount("round_size"),
  currency: text("currency").notNull().default("EUR"),
  sectors: text("sectors").array().notNull().default([]),
  traction: text("traction"),
  teamSize: integer("team_size"),
  contactEmail: text("contact_email").notNull(),
  website: text("website"),
  deckId: uuid("deck_id").references(() => decks.id, { onDelete: "set null" }),
  published: boolean("published").notNull().default(false),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  updatedAt: updatedAt(),
}, (t) => [index("listings_published_idx").on(t.published, t.publishedAt)]);

/** Investors hide listings from their own sourcing feed. */
export const listingHides = pgTable(
  "listing_hides",
  {
    investorWorkspaceId: uuid("investor_workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    listingWorkspaceId: uuid("listing_workspace_id")
      .notNull()
      .references(() => listings.workspaceId, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("listing_hides_pk").on(t.investorWorkspaceId, t.listingWorkspaceId)],
);
