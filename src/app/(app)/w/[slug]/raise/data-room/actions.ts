"use server";

import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb, type Tx } from "@/db";
import { dataRoomAccessLog, dataRoomFiles, dataRoomFolders, dataRoomGrants, files, raiseInvestors } from "@/db/schema";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { randomToken } from "@/lib/crypto";
import { canView } from "@/lib/entitlements";
import { beginUpload, finishUpload, storedBytes, UPLOAD_RULES, UploadRejected } from "@/lib/files";
import { fileSize } from "@/lib/format";
import {
  countAttempt,
  discardUnfinishedUpload,
  folderLockKey,
  grantUrl,
  sendGrantInvitation,
} from "@/lib/raise/data-room";
import {
  FILE_LABEL_MAX,
  FOLDER_NAME_MAX,
  MAX_FOLDERS,
  canDeleteFolder,
  fitsQuota,
  grantState,
  isPermutation,
  normalizeEmail,
} from "@/lib/raise/data-room-rules";
import { AuthorizationError, authorizeWorkspace, type WorkspaceContext } from "@/lib/session";
import { deleteObject } from "@/lib/storage";

const FEATURE = { feature: "raise_crm" } as const;

/**
 * Revoking and re-sending serve grants that already exist, so they stay available while the
 * workspace is read-only after a downgrade: a founder can always cut access off.
 */
async function authorizeExistingGrants(slug: string): Promise<WorkspaceContext> {
  const ctx = await authorizeWorkspace(slug);
  if (!canView(ctx.access, "raise_crm")) {
    throw new AuthorizationError("This needs a paid plan. Start a trial or choose a plan in Billing.");
  }
  return ctx;
}

const quotaLockKey = (workspaceId: string) => `data_room_quota:${workspaceId}`;
const grantLockKey = (workspaceId: string) => `data_room_grants:${workspaceId}`;

const folderName = z
  .string()
  .trim()
  .min(1, "Name the folder")
  .max(FOLDER_NAME_MAX, `Keep it under ${FOLDER_NAME_MAX} characters`);

const fileLabel = z
  .string()
  .trim()
  .min(1, "Name the file")
  .max(FILE_LABEL_MAX, `Keep it under ${FILE_LABEL_MAX} characters`);

// ---------- folders ----------

const createFolderSchema = z.object({ name: folderName });

export async function createFolderAction(slug: string, input: z.input<typeof createFolderSchema>): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const parsed = createFolderSchema.safeParse(input);
    if (!parsed.success) return fail("Check the folder name.", zodFieldErrors(parsed.error));
    const workspaceId = ctx.workspace.id;

    const created = await getDb().transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${folderLockKey(workspaceId)}, 0))`);
      const [{ count, next } = { count: 0, next: 0 }] = await tx
        .select({
          count: sql<number>`count(*)::int`,
          next: sql<number>`coalesce(max(${dataRoomFolders.position}), -1)::int + 1`,
        })
        .from(dataRoomFolders)
        .where(eq(dataRoomFolders.workspaceId, workspaceId));
      if (count >= MAX_FOLDERS) return null;
      const [folder] = await tx
        .insert(dataRoomFolders)
        .values({ workspaceId, name: parsed.data.name, kind: "other", position: next })
        .returning({ id: dataRoomFolders.id });
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "data_room_folder.create",
          targetType: "data_room_folder",
          targetId: folder!.id,
          meta: { name: parsed.data.name },
        },
        tx,
      );
      return folder!;
    });
    if (!created) return fail(`A data room can have up to ${MAX_FOLDERS} folders.`);

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

const renameFolderSchema = z.object({ folderId: z.uuid(), name: folderName });

export async function renameFolderAction(slug: string, input: z.input<typeof renameFolderSchema>): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const parsed = renameFolderSchema.safeParse(input);
    if (!parsed.success) return fail("Check the folder name.", zodFieldErrors(parsed.error));
    const workspaceId = ctx.workspace.id;

    const [folder] = await getDb()
      .update(dataRoomFolders)
      .set({ name: parsed.data.name })
      .where(and(eq(dataRoomFolders.id, parsed.data.folderId), eq(dataRoomFolders.workspaceId, workspaceId)))
      .returning({ id: dataRoomFolders.id });
    if (!folder) return fail("That folder no longer exists.");

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

const reorderSchema = z.object({ folderIds: z.array(z.uuid()).min(1).max(MAX_FOLDERS) });

/** Saves a new folder order. The list must hold exactly the workspace's folders. */
export async function reorderFoldersAction(slug: string, input: z.input<typeof reorderSchema>): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const parsed = reorderSchema.safeParse(input);
    if (!parsed.success) return fail("That order couldn’t be saved. Reload the page and try again.");
    const workspaceId = ctx.workspace.id;
    const order = parsed.data.folderIds;

    const saved = await getDb().transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${folderLockKey(workspaceId)}, 0))`);
      const current = await tx
        .select({ id: dataRoomFolders.id })
        .from(dataRoomFolders)
        .where(eq(dataRoomFolders.workspaceId, workspaceId));
      if (!isPermutation(current.map((f) => f.id), order)) return false;
      for (const [position, id] of order.entries()) {
        await tx
          .update(dataRoomFolders)
          .set({ position })
          .where(and(eq(dataRoomFolders.id, id), eq(dataRoomFolders.workspaceId, workspaceId)));
      }
      return true;
    });
    if (!saved) return fail("The folders changed in the meantime. Reload the page and try again.");

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

/** Deletes an empty custom folder and drops it from every grant. */
export async function deleteFolderAction(slug: string, folderId: string): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const id = z.uuid().safeParse(folderId);
    if (!id.success) return fail("That folder no longer exists.");
    const workspaceId = ctx.workspace.id;

    const result = await getDb().transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${folderLockKey(workspaceId)}, 0))`);
      const [folder] = await tx
        .select({ id: dataRoomFolders.id, kind: dataRoomFolders.kind, name: dataRoomFolders.name })
        .from(dataRoomFolders)
        .where(and(eq(dataRoomFolders.id, id.data), eq(dataRoomFolders.workspaceId, workspaceId)))
        .for("update");
      if (!folder) return "missing" as const;
      const [{ fileCount } = { fileCount: 0 }] = await tx
        .select({ fileCount: sql<number>`count(*)::int` })
        .from(dataRoomFiles)
        .where(eq(dataRoomFiles.folderId, folder.id));
      if (!canDeleteFolder({ kind: folder.kind, fileCount })) return folder.kind === "other" ? ("not_empty" as const) : ("default" as const);

      await tx
        .update(dataRoomGrants)
        .set({ folderIds: sql`array_remove(${dataRoomGrants.folderIds}, ${folder.id}::uuid)` })
        .where(and(eq(dataRoomGrants.workspaceId, workspaceId), sql`${folder.id}::uuid = any(${dataRoomGrants.folderIds})`));
      await tx.delete(dataRoomFolders).where(eq(dataRoomFolders.id, folder.id));
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "data_room_folder.delete",
          targetType: "data_room_folder",
          targetId: folder.id,
          meta: { name: folder.name },
        },
        tx,
      );
      return "deleted" as const;
    });
    if (result === "missing") return fail("That folder no longer exists.");
    if (result === "not_empty") return fail("Remove the files in this folder first.");
    if (result === "default") return fail("The standard folders stay. Rename it instead, or leave it empty.");

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

// ---------- uploads ----------

const RULE = UPLOAD_RULES.data_room;

const beginSchema = z.object({
  folderId: z.uuid(),
  filename: z.string().trim().min(1, "Choose a file").max(200),
  contentType: z.enum(RULE.types, `Use ${RULE.label}.`),
  sizeBytes: z.number().int().positive().max(RULE.maxBytes, `That file is too large. Use ${RULE.label}.`),
});

/**
 * Registers a pending data room file and returns the presigned URL the browser uploads to.
 * The plan's storage allowance is checked first, counting files still uploading.
 */
export async function beginDataRoomUploadAction(
  slug: string,
  input: z.input<typeof beginSchema>,
): Promise<ActionResult<{ fileId: string; uploadUrl: string }>> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const parsed = beginSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Choose a different file.", zodFieldErrors(parsed.error));
    const { folderId, ...upload } = parsed.data;
    const workspaceId = ctx.workspace.id;

    const [folder] = await getDb()
      .select({ id: dataRoomFolders.id })
      .from(dataRoomFolders)
      .where(and(eq(dataRoomFolders.id, folderId), eq(dataRoomFolders.workspaceId, workspaceId)))
      .limit(1);
    if (!folder) return fail("That folder no longer exists. Reload the page.");

    const limit = ctx.access.limits.dataRoomBytes;
    const used = await storedBytes(workspaceId, "data_room");
    if (!fitsQuota(used, upload.sizeBytes, limit)) {
      return fail(
        `This file needs ${fileSize(upload.sizeBytes)}, and ${fileSize(Math.max(0, limit - used))} of your ${fileSize(limit)} is free. Remove files you no longer share to make room.`,
      );
    }

    const begun = await beginUpload({ workspaceId, userId: ctx.user.id, purpose: "data_room", ...upload });
    return ok(begun);
  } catch (error) {
    return toActionError(error);
  }
}

const finishSchema = z.object({ folderId: z.uuid(), fileId: z.uuid(), label: fileLabel });

/**
 * Verifies the uploaded bytes and files them in the folder. The allowance is enforced again
 * here, under a per-workspace lock, against files already in the room, so two uploads
 * finishing together can't overshoot it. A rejected upload is removed so its space counts again.
 */
export async function finishDataRoomUploadAction(
  slug: string,
  input: z.input<typeof finishSchema>,
): Promise<ActionResult<{ dataRoomFileId: string }>> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const parsed = finishSchema.safeParse(input);
    if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
    const { folderId, fileId, label } = parsed.data;
    const workspaceId = ctx.workspace.id;
    const db = getDb();

    const [pending] = await db
      .select({ purpose: files.purpose })
      .from(files)
      .where(and(eq(files.id, fileId), eq(files.workspaceId, workspaceId)))
      .limit(1);
    if (pending?.purpose !== "data_room") return fail("That upload was not found. Try again.");

    let file: typeof files.$inferSelect;
    try {
      file = await finishUpload(workspaceId, fileId);
    } catch (error) {
      if (error instanceof UploadRejected) await discardUnfinishedUpload(workspaceId, fileId);
      throw error;
    }

    const limit = ctx.access.limits.dataRoomBytes;
    const outcome = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${quotaLockKey(workspaceId)}, 0))`);
      const [existing] = await tx
        .select({ id: dataRoomFiles.id })
        .from(dataRoomFiles)
        .where(and(eq(dataRoomFiles.workspaceId, workspaceId), eq(dataRoomFiles.fileId, fileId)))
        .limit(1);
      if (existing) return { kind: "filed" as const, id: existing.id };

      // Holds the folder until the file is in it, so a concurrent delete sees the folder as not empty.
      const [folder] = await tx
        .select({ id: dataRoomFolders.id })
        .from(dataRoomFolders)
        .where(and(eq(dataRoomFolders.id, folderId), eq(dataRoomFolders.workspaceId, workspaceId)))
        .for("share");
      if (!folder) return { kind: "no_folder" as const };

      const [{ used } = { used: 0 }] = await tx
        .select({ used: sql<number>`coalesce(sum(${files.sizeBytes}), 0)::bigint`.mapWith(Number) })
        .from(dataRoomFiles)
        .innerJoin(files, eq(files.id, dataRoomFiles.fileId))
        .where(eq(dataRoomFiles.workspaceId, workspaceId));
      if (!fitsQuota(used, file.sizeBytes, limit)) return { kind: "over_quota" as const };

      const [created] = await tx
        .insert(dataRoomFiles)
        .values({ workspaceId, folderId, fileId, label })
        .returning({ id: dataRoomFiles.id });
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "data_room_file.upload",
          targetType: "data_room_file",
          targetId: created!.id,
          meta: { fileId, folderId, sizeBytes: file.sizeBytes, contentType: file.contentType },
        },
        tx,
      );
      return { kind: "filed" as const, id: created!.id };
    });

    if (outcome.kind !== "filed") {
      await removeReadyUpload(workspaceId, file);
      return fail(
        outcome.kind === "no_folder"
          ? "That folder was deleted while the file uploaded. Upload it to another folder."
          : `There’s no room left in your ${fileSize(limit)} data room for this file. Remove files you no longer share, then upload it again.`,
      );
    }

    refresh();
    return ok({ dataRoomFileId: outcome.id });
  } catch (error) {
    return toActionError(error);
  }
}

/** A verified upload that never made it into a folder: its bytes and row go. */
async function removeReadyUpload(workspaceId: string, file: typeof files.$inferSelect): Promise<void> {
  await deleteObject(file.storageKey);
  await getDb()
    .delete(files)
    .where(and(eq(files.id, file.id), eq(files.workspaceId, workspaceId)));
}

/** Clears an upload the browser gave up on (cancelled or failed), so its space counts again. */
export async function discardDataRoomUploadAction(slug: string, fileId: string): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const id = z.uuid().safeParse(fileId);
    if (!id.success) return ok(null);
    await discardUnfinishedUpload(ctx.workspace.id, id.data);
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

// ---------- files ----------

const renameFileSchema = z.object({ dataRoomFileId: z.uuid(), label: fileLabel });

export async function renameFileAction(slug: string, input: z.input<typeof renameFileSchema>): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const parsed = renameFileSchema.safeParse(input);
    if (!parsed.success) return fail("Check the file name.", zodFieldErrors(parsed.error));

    const [file] = await getDb()
      .update(dataRoomFiles)
      .set({ label: parsed.data.label })
      .where(and(eq(dataRoomFiles.id, parsed.data.dataRoomFileId), eq(dataRoomFiles.workspaceId, ctx.workspace.id)))
      .returning({ id: dataRoomFiles.id });
    if (!file) return fail("That file is no longer in the data room.");

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

/**
 * Removes a file from the data room and deletes its stored object. Storage goes first so a
 * retry after a failure finishes the job instead of leaving a row pointing at nothing.
 */
export async function removeFileAction(slug: string, dataRoomFileId: string): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const id = z.uuid().safeParse(dataRoomFileId);
    if (!id.success) return fail("That file is no longer in the data room.");
    const workspaceId = ctx.workspace.id;
    const db = getDb();

    const [entry] = await db
      .select({ id: dataRoomFiles.id, label: dataRoomFiles.label, fileId: files.id, storageKey: files.storageKey })
      .from(dataRoomFiles)
      .innerJoin(files, eq(files.id, dataRoomFiles.fileId))
      .where(and(eq(dataRoomFiles.id, id.data), eq(dataRoomFiles.workspaceId, workspaceId)))
      .limit(1);
    if (!entry) return fail("That file is no longer in the data room.");

    await deleteObject(entry.storageKey);
    await db.transaction(async (tx) => {
      const [{ accessEntries } = { accessEntries: 0 }] = await tx
        .select({ accessEntries: sql<number>`count(*)::int` })
        .from(dataRoomAccessLog)
        .where(eq(dataRoomAccessLog.dataRoomFileId, entry.id));
      await tx.delete(dataRoomFiles).where(eq(dataRoomFiles.id, entry.id));
      await tx.delete(files).where(and(eq(files.id, entry.fileId), eq(files.workspaceId, workspaceId)));
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "data_room_file.remove",
          targetType: "data_room_file",
          targetId: entry.id,
          // The file's access log rows go with it (cascade); the audit trail keeps the count.
          meta: { fileId: entry.fileId, label: entry.label, accessEntries },
        },
        tx,
      );
    });

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

// ---------- grants ----------

const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter an email like name@fund.com").max(254, "Use a shorter email"));

const futureMoment = z.iso
  .datetime({ offset: true, error: "Pick a date" })
  .transform((v) => new Date(v))
  .refine((d) => d.getTime() > Date.now(), "Pick a date from today on")
  .nullable();

const folderIdsSchema = z
  .array(z.uuid())
  .min(1, "Pick at least one folder")
  .max(MAX_FOLDERS)
  .transform((ids) => [...new Set(ids)]);

const createGrantSchema = z.object({
  raiseInvestorId: z.uuid().nullable(),
  email,
  folderIds: folderIdsSchema,
  allowDownload: z.boolean(),
  expiresAt: futureMoment,
  sendInvite: z.boolean(),
});

/** Folder ids that belong to the workspace, or null when any doesn't. */
async function ownFolders(workspaceId: string, folderIds: string[]): Promise<string[] | null> {
  const rows = await getDb()
    .select({ id: dataRoomFolders.id })
    .from(dataRoomFolders)
    .where(and(eq(dataRoomFolders.workspaceId, workspaceId), inArray(dataRoomFolders.id, folderIds)))
    .orderBy(asc(dataRoomFolders.position));
  return rows.length === folderIds.length ? rows.map((r) => r.id) : null;
}

/** Another live grant for this email, so the same person doesn't end up with two links. */
async function activeGrantFor(
  tx: Tx,
  workspaceId: string,
  recipientEmail: string,
  exceptId: string | null,
): Promise<boolean> {
  const rows = await tx
    .select({ id: dataRoomGrants.id, revokedAt: dataRoomGrants.revokedAt, expiresAt: dataRoomGrants.expiresAt })
    .from(dataRoomGrants)
    .where(and(eq(dataRoomGrants.workspaceId, workspaceId), eq(dataRoomGrants.recipientEmail, recipientEmail)));
  const now = new Date();
  return rows.some((g) => g.id !== exceptId && grantState(g, now) === "active");
}

/** Gives one person access to chosen folders. Returns the room link to send. */
export async function createGrantAction(
  slug: string,
  input: z.input<typeof createGrantSchema>,
): Promise<ActionResult<{ grantId: string; url: string }>> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const parsed = createGrantSchema.safeParse(input);
    if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
    const { raiseInvestorId, folderIds, allowDownload, expiresAt, sendInvite } = parsed.data;
    const recipientEmail = normalizeEmail(parsed.data.email);
    const workspaceId = ctx.workspace.id;
    const db = getDb();

    if (raiseInvestorId) {
      const [investor] = await db
        .select({ id: raiseInvestors.id })
        .from(raiseInvestors)
        .where(and(eq(raiseInvestors.id, raiseInvestorId), eq(raiseInvestors.workspaceId, workspaceId)))
        .limit(1);
      if (!investor) return fail("That investor is no longer on your pipeline.", { raiseInvestorId: "Pick an investor" });
    }
    const folders = await ownFolders(workspaceId, folderIds);
    if (!folders) return fail("A folder was removed in the meantime. Pick the folders again.", { folderIds: "Pick the folders again" });

    const grantSlug = randomToken(16);
    const grant = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${grantLockKey(workspaceId)}, 0))`);
      if (await activeGrantFor(tx, workspaceId, recipientEmail, null)) return null;
      const [created] = await tx
        .insert(dataRoomGrants)
        .values({
          workspaceId,
          raiseInvestorId,
          recipientEmail,
          slug: grantSlug,
          folderIds: folders,
          allowDownload,
          expiresAt,
          createdBy: ctx.user.id,
        })
        .returning({ id: dataRoomGrants.id });
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "data_room_grant.create",
          targetType: "data_room_grant",
          targetId: created!.id,
          meta: { raiseInvestorId, email: recipientEmail, folderIds: folders, allowDownload, expiresAt },
        },
        tx,
      );
      return created!;
    });
    if (!grant) {
      return fail(`${recipientEmail} already has access. Change that access instead.`, { email: "Already has access" });
    }

    if (sendInvite) await sendGrantInvitation({ workspaceId, grantId: grant.id, senderName: ctx.user.name });
    refresh();
    return ok({ grantId: grant.id, url: grantUrl(grantSlug) });
  } catch (error) {
    return toActionError(error);
  }
}

const updateGrantSchema = z.object({
  grantId: z.uuid(),
  email,
  folderIds: folderIdsSchema,
  allowDownload: z.boolean(),
  expiresAt: futureMoment,
});

/**
 * Changes a live grant's folders, downloads, expiry or email. A new email signs the old
 * address out of the room at once (its access cookie no longer matches) and gets the invitation.
 */
export async function updateGrantAction(slug: string, input: z.input<typeof updateGrantSchema>): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const parsed = updateGrantSchema.safeParse(input);
    if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
    const { grantId, folderIds, allowDownload, expiresAt } = parsed.data;
    const recipientEmail = normalizeEmail(parsed.data.email);
    const workspaceId = ctx.workspace.id;

    const folders = await ownFolders(workspaceId, folderIds);
    if (!folders) return fail("A folder was removed in the meantime. Pick the folders again.", { folderIds: "Pick the folders again" });

    const result = await getDb().transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${grantLockKey(workspaceId)}, 0))`);
      const [current] = await tx
        .select({ id: dataRoomGrants.id, recipientEmail: dataRoomGrants.recipientEmail })
        .from(dataRoomGrants)
        .where(and(eq(dataRoomGrants.id, grantId), eq(dataRoomGrants.workspaceId, workspaceId), isNull(dataRoomGrants.revokedAt)))
        .for("update");
      if (!current) return "missing" as const;
      if (await activeGrantFor(tx, workspaceId, recipientEmail, grantId)) return "duplicate" as const;
      const emailChanged = current.recipientEmail !== recipientEmail;

      await tx
        .update(dataRoomGrants)
        .set({ recipientEmail, folderIds: folders, allowDownload, expiresAt })
        .where(eq(dataRoomGrants.id, grantId));
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "data_room_grant.update",
          targetType: "data_room_grant",
          targetId: grantId,
          meta: { email: recipientEmail, emailChanged, folderIds: folders, allowDownload, expiresAt },
        },
        tx,
      );
      return emailChanged ? ("email_changed" as const) : ("updated" as const);
    });
    if (result === "missing") return fail("This access was revoked or no longer exists.");
    if (result === "duplicate") {
      return fail(`${recipientEmail} already has access. Change that access instead.`, { email: "Already has access" });
    }

    if (result === "email_changed") await sendGrantInvitation({ workspaceId, grantId, senderName: ctx.user.name });
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

/** Ends a grant for good. Every page and file route checks the grant, so access stops at once. */
export async function revokeGrantAction(slug: string, grantId: string): Promise<ActionResult> {
  try {
    const ctx = await authorizeExistingGrants(slug);
    const id = z.uuid().safeParse(grantId);
    if (!id.success) return fail("That access no longer exists.");
    const workspaceId = ctx.workspace.id;

    const revoked = await getDb().transaction(async (tx) => {
      const [row] = await tx
        .update(dataRoomGrants)
        .set({ revokedAt: new Date() })
        .where(and(eq(dataRoomGrants.id, id.data), eq(dataRoomGrants.workspaceId, workspaceId), isNull(dataRoomGrants.revokedAt)))
        .returning({ id: dataRoomGrants.id });
      if (!row) return null;
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "data_room_grant.revoke",
          targetType: "data_room_grant",
          targetId: row.id,
        },
        tx,
      );
      return row;
    });
    if (!revoked) return fail("This access was already revoked or no longer exists.");

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

const RESENDS_PER_HOUR = 3;

/** Emails the room link to the grant's address again. */
export async function resendGrantInvitationAction(slug: string, grantId: string): Promise<ActionResult> {
  try {
    const ctx = await authorizeExistingGrants(slug);
    const id = z.uuid().safeParse(grantId);
    if (!id.success) return fail("That access no longer exists.");
    const workspaceId = ctx.workspace.id;

    const [grant] = await getDb()
      .select({ id: dataRoomGrants.id, revokedAt: dataRoomGrants.revokedAt, expiresAt: dataRoomGrants.expiresAt })
      .from(dataRoomGrants)
      .where(and(eq(dataRoomGrants.id, id.data), eq(dataRoomGrants.workspaceId, workspaceId)))
      .limit(1);
    if (!grant) return fail("That access no longer exists.");
    if (grantState(grant, new Date()) !== "active") return fail("This access has ended. Share the data room again instead.");
    if (!(await countAttempt(`data_room.invite_resend:${grant.id}`, RESENDS_PER_HOUR, 3_600_000))) {
      return fail(`The invitation was sent ${RESENDS_PER_HOUR} times in the last hour. Try again later.`);
    }

    await sendGrantInvitation({ workspaceId, grantId: grant.id, senderName: ctx.user.name });
    await recordAudit({
      workspaceId,
      actorType: "user",
      actorId: ctx.user.id,
      action: "data_room_grant.resend",
      targetType: "data_room_grant",
      targetId: grant.id,
    });
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}
