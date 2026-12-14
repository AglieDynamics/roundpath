import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { createdAt, id, updatedAt } from "./columns";
import {
  actorType,
  billingInterval,
  filePurpose,
  fileStatus,
  jobStatus,
  memberRole,
  plan,
  staffRole,
  subscriptionStatus,
  workspaceKind,
} from "./enums";

/** A workspace is one founder team (Raise CRM) or one investor team (Portfolio). */
export const workspaces = pgTable(
  "workspaces",
  {
    id: id(),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    kind: workspaceKind("kind").notNull(),
    /** Directory record this investor workspace manages (thesis edits update it). */
    directoryInvestorId: text("directory_investor_id"),
    /** Sandbox workspaces hold sample data for API integration work; never billed. */
    sandboxOf: uuid("sandbox_of"),
    brandColor: text("brand_color"),
    logoFileId: uuid("logo_file_id"),
    /** Who created it; null once that person has deleted their account. */
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // One workspace manages a given directory record.
    uniqueIndex("workspaces_directory_investor_idx").on(t.directoryInvestorId).where(sql`${t.directoryInvestorId} is not null`),
  ],
);

export const workspaceMembers = pgTable(
  "workspace_members",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: memberRole("role").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.userId] }), index("members_user_idx").on(t.userId)],
);

export const workspaceInvites = pgTable(
  "workspace_invites",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: memberRole("role").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    /** Null once the inviter has deleted their account. */
    invitedBy: text("invited_by").references(() => user.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("invites_workspace_idx").on(t.workspaceId),
    // One open invite per email per workspace; resending refreshes it.
    uniqueIndex("invites_open_email_idx")
      .on(t.workspaceId, sql`lower(${t.email})`)
      .where(sql`${t.acceptedAt} is null`),
  ],
);

/**
 * One row per workspace. Trials run in-app without a card; paid plans are driven by
 * Stripe webhooks. After a downgrade the workspace stays readable until readOnlyUntil.
 */
export const subscriptions = pgTable("subscriptions", {
  workspaceId: uuid("workspace_id")
    .primaryKey()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  plan: plan("plan").notNull().default("free"),
  status: subscriptionStatus("status").notNull().default("none"),
  interval: billingInterval("interval"),
  seats: integer("seats").notNull().default(1),
  trialPlan: plan("trial_plan"),
  trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }),
  trialUsedAt: timestamp("trial_used_at", { withTimezone: true }),
  currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
  cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
  /** Plan whose data the workspace keeps read access to after a downgrade. */
  readOnlyPlan: plan("read_only_plan"),
  readOnlyUntil: timestamp("read_only_until", { withTimezone: true }),
  stripeCustomerId: text("stripe_customer_id").unique(),
  stripeSubscriptionId: text("stripe_subscription_id").unique(),
  updatedAt: updatedAt(),
});

/** Investor Fund is sold by demo. */
export const demoRequests = pgTable("demo_requests", {
  id: id(),
  workspaceId: uuid("workspace_id").references(() => workspaces.id, { onDelete: "set null" }),
  userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  email: text("email").notNull(),
  firm: text("firm").notNull(),
  aumBand: text("aum_band"),
  message: text("message"),
  createdAt: createdAt(),
  handledAt: timestamp("handled_at", { withTimezone: true }),
});

/**
 * Every stored object. Bytes live in S3-compatible storage under storageKey; rows are
 * created as `pending` when an upload URL is issued and become `ready` once verified.
 */
export const files = pgTable(
  "files",
  {
    id: id(),
    workspaceId: uuid("workspace_id").references(() => workspaces.id, { onDelete: "cascade" }),
    purpose: filePurpose("purpose").notNull(),
    storageKey: text("storage_key").notNull().unique(),
    filename: text("filename").notNull(),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sha256: text("sha256"),
    pageCount: integer("page_count"),
    status: fileStatus("status").notNull().default("pending"),
    rejectReason: text("reject_reason"),
    uploadedBy: text("uploaded_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("files_workspace_idx").on(t.workspaceId)],
);

/** Append-only log of views, downloads, edits, exports, API calls and AI actions. Kept 7 years. */
export const auditEvents = pgTable(
  "audit_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    workspaceId: uuid("workspace_id").references(() => workspaces.id, { onDelete: "set null" }),
    actorType: actorType("actor_type").notNull(),
    actorId: text("actor_id"),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    meta: jsonb("meta").$type<Record<string, unknown>>(),
    ip: text("ip"),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
  },
  (t) => [
    index("audit_workspace_time_idx").on(t.workspaceId, t.createdAt),
    index("audit_target_idx").on(t.targetType, t.targetId),
  ],
);

/** Durable background work: scoring, emails, webhook deliveries, reminders. */
export const jobs = pgTable(
  "jobs",
  {
    id: id(),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    status: jobStatus("status").notNull().default("queued"),
    runAt: timestamp("run_at", { withTimezone: true }).notNull().defaultNow(),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    lastError: text("last_error"),
    dedupeKey: text("dedupe_key"),
    createdAt: createdAt(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    index("jobs_due_idx").on(t.status, t.runAt),
    uniqueIndex("jobs_dedupe_idx")
      .on(t.dedupeKey)
      .where(sql`${t.dedupeKey} is not null and ${t.status} in ('queued','running')`),
  ],
);

/** Fixed-window request counters for API rate limiting. */
export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.key, t.windowStart] })],
);

/** RoundPath's own named reviewer roster for Premium evaluations. */
export const staffMembers = pgTable("staff_members", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  role: staffRole("role").notNull(),
  /** Review lead: receives SLA alerts and runs weekly quality sampling. */
  isLead: boolean("is_lead").notNull().default(false),
  freelance: boolean("freelance").notNull().default(false),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
});

/** Tasks for either side: follow-ups, diligence actions, reminders. */
export const tasks = pgTable(
  "tasks",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    dueDate: date("due_date", { mode: "string" }),
    assigneeId: text("assignee_id").references(() => user.id, { onDelete: "set null" }),
    /** e.g. "raise_investor", "deal", "portfolio_company" */
    relatedType: text("related_type"),
    relatedId: uuid("related_id"),
    doneAt: timestamp("done_at", { withTimezone: true }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    index("tasks_workspace_due_idx").on(t.workspaceId, t.dueDate),
    index("tasks_related_idx").on(t.workspaceId, t.relatedType, t.relatedId),
  ],
);

/** Pre-launch early-access requests from the landing page. One row per email and side. */
export const accessRequests = pgTable(
  "access_requests",
  {
    id: id(),
    side: workspaceKind("side").notNull(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    company: text("company").notNull(),
    interest: text("interest").notNull(),
    message: text("message"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("access_requests_email_side_idx").on(t.email, t.side)],
);
