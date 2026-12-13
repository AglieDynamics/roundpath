import "server-only";
import { and, asc, desc, eq, inArray, max, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  auditEvents,
  companies,
  dataRoomAccessLog,
  dataRoomFiles,
  dataRoomFolders,
  dataRoomGrants,
  files,
  raiseInvestors,
  rateLimits,
  workspaces,
} from "@/db/schema";
import { env } from "@/lib/env";
import { date } from "@/lib/format";
import { absoluteUrl } from "@/lib/http";
import { enqueueJob } from "@/lib/jobs/queue";
import {
  DEFAULT_FOLDERS,
  grantRecipientLabel,
  isAccessAction,
  type AccessAction,
  type FolderKind,
} from "@/lib/raise/data-room-rules";
import { windowStart } from "@/lib/raise/links-rules";
import { deleteObject } from "@/lib/storage";

/**
 * Founder-side reads and helpers for the data room. Every query is scoped to one workspace;
 * callers authorize the workspace first.
 */

/** Audit action recorded when a viewer confirms their email; its first occurrence per grant is the first open. */
export const VERIFY_AUDIT_ACTION = "data_room.verify";

/** Serialises folder setup and position numbering per workspace. */
export function folderLockKey(workspaceId: string): string {
  return `data_room_folders:${workspaceId}`;
}

/** The public URL of a grant's room. */
export function grantUrl(slug: string): string {
  return absoluteUrl(`/room/${slug}`, env.APP_URL);
}

export function grantDetailPath(workspaceSlug: string, grantId: string): string {
  return `/w/${workspaceSlug}/raise/data-room/access/${grantId}`;
}

// ---------- folders and files ----------

/** Creates Financials, Legal, Cap table and Product the first time a workspace opens its data room. */
export async function ensureDefaultFolders(workspaceId: string): Promise<void> {
  await getDb().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${folderLockKey(workspaceId)}, 0))`);
    const [existing] = await tx
      .select({ id: dataRoomFolders.id })
      .from(dataRoomFolders)
      .where(eq(dataRoomFolders.workspaceId, workspaceId))
      .limit(1);
    if (existing) return;
    await tx
      .insert(dataRoomFolders)
      .values(DEFAULT_FOLDERS.map((folder, position) => ({ workspaceId, name: folder.name, kind: folder.kind, position })));
  });
}

export type FileStats = { views: number; downloads: number; lastAccessAt: Date | null };

export type DataRoomFile = {
  id: string;
  folderId: string;
  label: string;
  /** The stored object, opened by members through /api/files/[id]. */
  fileId: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  createdAt: Date;
  stats: FileStats;
};

export type DataRoomFolder = { id: string; name: string; kind: FolderKind; files: DataRoomFile[] };

const NO_STATS: FileStats = { views: 0, downloads: 0, lastAccessAt: null };

const viewCount = sql<number>`count(*) filter (where ${dataRoomAccessLog.action} = 'view')`.mapWith(Number);
const downloadCount = sql<number>`count(*) filter (where ${dataRoomAccessLog.action} = 'download')`.mapWith(Number);

/** Folders in their order, each with its ready files and how often investors opened them. */
export async function listDataRoom(workspaceId: string): Promise<DataRoomFolder[]> {
  const db = getDb();
  const [folders, fileRows, stats] = await Promise.all([
    db
      .select({ id: dataRoomFolders.id, name: dataRoomFolders.name, kind: dataRoomFolders.kind })
      .from(dataRoomFolders)
      .where(eq(dataRoomFolders.workspaceId, workspaceId))
      .orderBy(asc(dataRoomFolders.position), asc(dataRoomFolders.createdAt)),
    db
      .select({
        id: dataRoomFiles.id,
        folderId: dataRoomFiles.folderId,
        label: dataRoomFiles.label,
        fileId: files.id,
        filename: files.filename,
        contentType: files.contentType,
        sizeBytes: files.sizeBytes,
        createdAt: dataRoomFiles.createdAt,
      })
      .from(dataRoomFiles)
      .innerJoin(files, and(eq(files.id, dataRoomFiles.fileId), eq(files.status, "ready")))
      .where(eq(dataRoomFiles.workspaceId, workspaceId))
      .orderBy(asc(dataRoomFiles.label), asc(dataRoomFiles.createdAt)),
    db
      .select({
        fileId: dataRoomAccessLog.dataRoomFileId,
        views: viewCount,
        downloads: downloadCount,
        lastAccessAt: max(dataRoomAccessLog.at),
      })
      .from(dataRoomAccessLog)
      .innerJoin(dataRoomFiles, eq(dataRoomFiles.id, dataRoomAccessLog.dataRoomFileId))
      .where(eq(dataRoomFiles.workspaceId, workspaceId))
      .groupBy(dataRoomAccessLog.dataRoomFileId),
  ]);

  const statsByFile = new Map(stats.map((s) => [s.fileId, { views: s.views, downloads: s.downloads, lastAccessAt: s.lastAccessAt }]));
  const filesByFolder = Map.groupBy(
    fileRows.map((f) => ({ ...f, stats: statsByFile.get(f.id) ?? NO_STATS })),
    (f) => f.folderId,
  );
  return folders.map((folder) => ({ ...folder, files: filesByFolder.get(folder.id) ?? [] }));
}

export type DataRoomFileDetail = DataRoomFile & { folderName: string };

/** One file in the workspace's data room, with its folder and access totals. */
export async function getDataRoomFile(workspaceId: string, dataRoomFileId: string): Promise<DataRoomFileDetail | null> {
  const db = getDb();
  const [row] = await db
    .select({
      id: dataRoomFiles.id,
      folderId: dataRoomFiles.folderId,
      folderName: dataRoomFolders.name,
      label: dataRoomFiles.label,
      fileId: files.id,
      filename: files.filename,
      contentType: files.contentType,
      sizeBytes: files.sizeBytes,
      createdAt: dataRoomFiles.createdAt,
    })
    .from(dataRoomFiles)
    .innerJoin(dataRoomFolders, eq(dataRoomFolders.id, dataRoomFiles.folderId))
    .innerJoin(files, and(eq(files.id, dataRoomFiles.fileId), eq(files.status, "ready")))
    .where(and(eq(dataRoomFiles.id, dataRoomFileId), eq(dataRoomFiles.workspaceId, workspaceId)))
    .limit(1);
  if (!row) return null;
  const [stats] = await db
    .select({ views: viewCount, downloads: downloadCount, lastAccessAt: max(dataRoomAccessLog.at) })
    .from(dataRoomAccessLog)
    .where(eq(dataRoomAccessLog.dataRoomFileId, row.id));
  return { ...row, stats: stats ?? NO_STATS };
}

// ---------- grants ----------

export type GrantSummary = {
  id: string;
  slug: string;
  url: string;
  recipientEmail: string;
  raiseInvestorId: string | null;
  investorName: string | null;
  /** Display name: the investor, else the email. */
  recipient: string;
  folderIds: string[];
  allowDownload: boolean;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  views: number;
  downloads: number;
  /** Latest email confirmation, view or download. */
  lastAccessAt: Date | null;
};

/** The workspace's grants (all, one, or one board investor's), newest first, with access totals. */
export async function listGrants(
  workspaceId: string,
  filter: { grantId?: string; raiseInvestorId?: string } = {},
): Promise<GrantSummary[]> {
  const db = getDb();
  const grants = await db
    .select({ grant: dataRoomGrants, investorName: raiseInvestors.name })
    .from(dataRoomGrants)
    .leftJoin(
      raiseInvestors,
      and(eq(raiseInvestors.id, dataRoomGrants.raiseInvestorId), eq(raiseInvestors.workspaceId, workspaceId)),
    )
    .where(
      and(
        eq(dataRoomGrants.workspaceId, workspaceId),
        filter.grantId ? eq(dataRoomGrants.id, filter.grantId) : undefined,
        filter.raiseInvestorId ? eq(dataRoomGrants.raiseInvestorId, filter.raiseInvestorId) : undefined,
      ),
    )
    .orderBy(desc(dataRoomGrants.createdAt));
  if (grants.length === 0) return [];
  const ids = grants.map((g) => g.grant.id);

  const [fileStats, verifications] = await Promise.all([
    db
      .select({
        grantId: dataRoomAccessLog.grantId,
        views: viewCount,
        downloads: downloadCount,
        lastAt: max(dataRoomAccessLog.at),
      })
      .from(dataRoomAccessLog)
      .where(inArray(dataRoomAccessLog.grantId, ids))
      .groupBy(dataRoomAccessLog.grantId),
    db
      .select({ grantId: auditEvents.targetId, lastAt: max(auditEvents.createdAt) })
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.workspaceId, workspaceId),
          eq(auditEvents.targetType, "data_room_grant"),
          eq(auditEvents.action, VERIFY_AUDIT_ACTION),
          inArray(auditEvents.targetId, ids),
        ),
      )
      .groupBy(auditEvents.targetId),
  ]);
  const statsByGrant = new Map(fileStats.map((s) => [s.grantId, s]));
  const verifiedByGrant = new Map(verifications.map((v) => [v.grantId, v.lastAt]));

  return grants.map(({ grant, investorName }) => {
    const stats = statsByGrant.get(grant.id);
    return {
      id: grant.id,
      slug: grant.slug,
      url: grantUrl(grant.slug),
      recipientEmail: grant.recipientEmail,
      raiseInvestorId: grant.raiseInvestorId,
      investorName,
      recipient: grantRecipientLabel({ investorName, recipientEmail: grant.recipientEmail }),
      folderIds: grant.folderIds,
      allowDownload: grant.allowDownload,
      expiresAt: grant.expiresAt,
      revokedAt: grant.revokedAt,
      createdAt: grant.createdAt,
      views: stats?.views ?? 0,
      downloads: stats?.downloads ?? 0,
      lastAccessAt: latest(stats?.lastAt ?? null, verifiedByGrant.get(grant.id) ?? null),
    };
  });
}

function latest(a: Date | null, b: Date | null): Date | null {
  if (!a) return b;
  if (!b) return a;
  return a > b ? a : b;
}

// ---------- access log ----------

export type AccessEntry = {
  id: string;
  at: Date;
  action: AccessAction;
  viewerEmail: string;
  dataRoomFileId: string;
  fileLabel: string;
  grantId: string;
  recipient: string;
};

/** Views and downloads, newest first, filtered to one grant or one file when given. */
export async function listAccess(
  workspaceId: string,
  filter: { grantId?: string; dataRoomFileId?: string; limit: number },
): Promise<AccessEntry[]> {
  const rows = await getDb()
    .select({
      id: dataRoomAccessLog.id,
      at: dataRoomAccessLog.at,
      action: dataRoomAccessLog.action,
      viewerEmail: dataRoomAccessLog.viewerEmail,
      dataRoomFileId: dataRoomAccessLog.dataRoomFileId,
      fileLabel: dataRoomFiles.label,
      grantId: dataRoomAccessLog.grantId,
      recipientEmail: dataRoomGrants.recipientEmail,
      investorName: raiseInvestors.name,
    })
    .from(dataRoomAccessLog)
    .innerJoin(dataRoomGrants, eq(dataRoomGrants.id, dataRoomAccessLog.grantId))
    .innerJoin(dataRoomFiles, eq(dataRoomFiles.id, dataRoomAccessLog.dataRoomFileId))
    .leftJoin(
      raiseInvestors,
      and(eq(raiseInvestors.id, dataRoomGrants.raiseInvestorId), eq(raiseInvestors.workspaceId, workspaceId)),
    )
    .where(
      and(
        eq(dataRoomGrants.workspaceId, workspaceId),
        filter.grantId ? eq(dataRoomAccessLog.grantId, filter.grantId) : undefined,
        filter.dataRoomFileId ? eq(dataRoomAccessLog.dataRoomFileId, filter.dataRoomFileId) : undefined,
      ),
    )
    .orderBy(desc(dataRoomAccessLog.at))
    .limit(filter.limit);

  return rows.flatMap(({ action, recipientEmail, investorName, ...row }) =>
    isAccessAction(action) ? [{ ...row, action, recipient: grantRecipientLabel({ investorName, recipientEmail }) }] : [],
  );
}

export type Verification = { at: Date; email: string };

/** When the grant's viewer confirmed their email, and which address it was then, newest first. */
export async function listVerifications(workspaceId: string, grantId: string): Promise<Verification[]> {
  const rows = await getDb()
    .select({ at: auditEvents.createdAt, meta: auditEvents.meta })
    .from(auditEvents)
    .where(
      and(
        eq(auditEvents.workspaceId, workspaceId),
        eq(auditEvents.targetType, "data_room_grant"),
        eq(auditEvents.targetId, grantId),
        eq(auditEvents.action, VERIFY_AUDIT_ACTION),
      ),
    )
    .orderBy(desc(auditEvents.createdAt));
  return rows.flatMap((r) => (typeof r.meta?.email === "string" ? [{ at: r.at, email: r.meta.email }] : []));
}

// ---------- people and email ----------

export type ShareableInvestor = { id: string; name: string; contactName: string | null; contactEmail: string | null };

/** Investors on the founder's raise board, for picking who gets access. */
export async function listShareableInvestors(workspaceId: string): Promise<ShareableInvestor[]> {
  return getDb()
    .select({
      id: raiseInvestors.id,
      name: raiseInvestors.name,
      contactName: raiseInvestors.contactName,
      contactEmail: raiseInvestors.contactEmail,
    })
    .from(raiseInvestors)
    .where(eq(raiseInvestors.workspaceId, workspaceId))
    .orderBy(asc(raiseInvestors.name));
}

/** The company name investors see: the company profile, else the workspace name. */
export async function companyName(workspaceId: string): Promise<string> {
  const [row] = await getDb()
    .select({ company: companies.name, workspace: workspaces.name })
    .from(workspaces)
    .leftJoin(companies, eq(companies.workspaceId, workspaces.id))
    .where(eq(workspaces.id, workspaceId))
    .limit(1);
  return row?.company ?? row?.workspace ?? "A founder";
}

/** Emails the grant's recipient a link to the room, with what they can see and until when. */
export async function sendGrantInvitation(input: { workspaceId: string; grantId: string; senderName: string }): Promise<void> {
  const db = getDb();
  const [grant] = await db
    .select()
    .from(dataRoomGrants)
    .where(and(eq(dataRoomGrants.id, input.grantId), eq(dataRoomGrants.workspaceId, input.workspaceId)))
    .limit(1);
  if (!grant) return;
  const [folders, company] = await Promise.all([
    grant.folderIds.length > 0
      ? db
          .select({ name: dataRoomFolders.name })
          .from(dataRoomFolders)
          .where(and(eq(dataRoomFolders.workspaceId, input.workspaceId), inArray(dataRoomFolders.id, grant.folderIds)))
          .orderBy(asc(dataRoomFolders.position))
      : Promise.resolve([]),
    companyName(input.workspaceId),
  ]);

  const text = [
    `${input.senderName} at ${company} gave you access to their data room on RoundPath.`,
    "",
    folders.length > 0 ? `Folders: ${folders.map((f) => f.name).join(", ")}` : null,
    grant.allowDownload ? "You can view and download the files." : "You can view the files in your browser. Downloads are off.",
    grant.expiresAt ? `Your access ends on ${date(grant.expiresAt)}.` : null,
    "",
    "Open the data room:",
    grantUrl(grant.slug),
    "",
    `You’ll confirm this email address (${grant.recipientEmail}) with a one-time code. ${company} sees which files you open, and each file shows your email as a watermark.`,
  ]
    .filter((line) => line !== null)
    .join("\n");

  await enqueueJob("email.send", {
    to: grant.recipientEmail,
    subject: `${company} shared their data room with you`,
    text,
  });
}

// ---------- attempt limits ----------

/**
 * Counts one attempt in a fixed window; false once the limit is passed. Each key must use
 * one window length, since the window start is part of the row's identity.
 */
export async function countAttempt(key: string, limit: number, windowMs: number): Promise<boolean> {
  const [row] = await getDb()
    .insert(rateLimits)
    .values({ key, windowStart: windowStart(new Date(), windowMs), count: 1 })
    .onConflictDoUpdate({
      target: [rateLimits.key, rateLimits.windowStart],
      set: { count: sql`${rateLimits.count} + 1` },
    })
    .returning({ count: rateLimits.count });
  return (row?.count ?? 1) <= limit;
}

// ---------- uploads ----------

/**
 * Removes a data room upload that never became a file: the object, if any bytes arrived, and
 * its row, so the space counts again. Ready files are removed through their data room entry.
 */
export async function discardUnfinishedUpload(workspaceId: string, fileId: string): Promise<void> {
  const db = getDb();
  const [file] = await db
    .select({ id: files.id, storageKey: files.storageKey })
    .from(files)
    .where(
      and(
        eq(files.id, fileId),
        eq(files.workspaceId, workspaceId),
        eq(files.purpose, "data_room"),
        inArray(files.status, ["pending", "rejected"]),
      ),
    )
    .limit(1);
  if (!file) return;
  await deleteObject(file.storageKey);
  await db.delete(files).where(eq(files.id, file.id));
}
