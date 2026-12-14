import "server-only";
import { and, eq } from "drizzle-orm";
import { getDb, type Tx } from "@/db";
import { files, pitchForms } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { deleteObject } from "@/lib/storage";
import { UPLOAD_RULES } from "@/lib/upload-rules";
import { findPublicForm } from "./forms";

/**
 * The investor's pitch-form logo: one file (purpose "logo") in the investor's workspace,
 * attached to the form by `pitch_forms.logo_file_id`. Uploading a new one replaces the old,
 * whose file and stored object are deleted. The public form serves it through
 * `/api/intake/{slug}/logo/{fileId}` while the form takes applications.
 */

const LOGO_TYPES: readonly string[] = UPLOAD_RULES.logo.types;

export type StoredLogo = { fileId: string; storageKey: string; contentType: string; sizeBytes: number };

/**
 * The logo file a public form shows, or null: the form isn't public right now (unknown slug,
 * turned off, plan without the hosted form), or the file isn't that form's current logo.
 */
export async function findPublicLogo(slug: string, fileId: string): Promise<StoredLogo | null> {
  const form = await findPublicForm(slug);
  if (!form?.logo || form.logo.fileId !== fileId) return null;
  const [file] = await getDb()
    .select({ fileId: files.id, storageKey: files.storageKey, contentType: files.contentType, sizeBytes: files.sizeBytes })
    .from(files)
    .where(and(eq(files.id, fileId), eq(files.workspaceId, form.workspaceId), eq(files.purpose, "logo"), eq(files.status, "ready")))
    .limit(1);
  return file && LOGO_TYPES.includes(file.contentType) ? file : null;
}

export type FormLogo = { fileId: string; filename: string; sizeBytes: number };

/** The logo attached to the workspace's form, for its settings page. */
export async function loadFormLogo(workspaceId: string): Promise<FormLogo | null> {
  const [row] = await getDb()
    .select({ fileId: files.id, filename: files.filename, sizeBytes: files.sizeBytes })
    .from(pitchForms)
    .innerJoin(files, and(eq(files.id, pitchForms.logoFileId), eq(files.workspaceId, pitchForms.workspaceId), eq(files.status, "ready")))
    .where(eq(pitchForms.workspaceId, workspaceId))
    .limit(1);
  return row ?? null;
}

export type LogoChange = { ok: true; replacedKey: string | null } | { ok: false; reason: string };

/** Detaches and deletes the form's current logo file inside the transaction; returns its storage key. */
async function dropCurrentLogo(tx: Tx, workspaceId: string, currentId: string | null, keep: string | null): Promise<string | null> {
  if (!currentId || currentId === keep) return null;
  const [removed] = await tx
    .delete(files)
    .where(and(eq(files.id, currentId), eq(files.workspaceId, workspaceId), eq(files.purpose, "logo")))
    .returning({ storageKey: files.storageKey });
  return removed?.storageKey ?? null;
}

/**
 * Attaches a verified logo upload to the workspace's form, replacing the previous logo. The
 * file must be a ready logo of this workspace uploaded by `userId`. Returns the replaced
 * file's storage key, for `deleteReplacedLogo` once the change is committed.
 */
export async function attachLogo(workspaceId: string, fileId: string, userId: string): Promise<LogoChange> {
  return getDb().transaction(async (tx): Promise<LogoChange> => {
    const [form] = await tx
      .select({ logoFileId: pitchForms.logoFileId })
      .from(pitchForms)
      .where(eq(pitchForms.workspaceId, workspaceId))
      .for("update")
      .limit(1);
    if (!form) return { ok: false, reason: "Save the pitch form first, then add your logo." };
    const [file] = await tx
      .select({ id: files.id, filename: files.filename, sizeBytes: files.sizeBytes, contentType: files.contentType })
      .from(files)
      .where(
        and(
          eq(files.id, fileId),
          eq(files.workspaceId, workspaceId),
          eq(files.purpose, "logo"),
          eq(files.status, "ready"),
          eq(files.uploadedBy, userId),
        ),
      )
      .limit(1);
    if (!file) return { ok: false, reason: "That upload was not found. Upload the logo again." };

    await tx.update(pitchForms).set({ logoFileId: file.id, updatedAt: new Date() }).where(eq(pitchForms.workspaceId, workspaceId));
    const replacedKey = await dropCurrentLogo(tx, workspaceId, form.logoFileId, file.id);
    await recordAudit(
      {
        workspaceId,
        actorType: "user",
        actorId: userId,
        action: "pitch_form.logo_update",
        targetType: "pitch_form",
        targetId: workspaceId,
        meta: { fileId: file.id, filename: file.filename, sizeBytes: file.sizeBytes, contentType: file.contentType, replaced: form.logoFileId },
      },
      tx,
    );
    return { ok: true, replacedKey };
  });
}

/** Takes the logo off the form and deletes its file. Refused when the form has no logo. */
export async function removeLogo(workspaceId: string, userId: string): Promise<LogoChange> {
  return getDb().transaction(async (tx): Promise<LogoChange> => {
    const [form] = await tx
      .select({ logoFileId: pitchForms.logoFileId })
      .from(pitchForms)
      .where(eq(pitchForms.workspaceId, workspaceId))
      .for("update")
      .limit(1);
    if (!form?.logoFileId) return { ok: false, reason: "The form has no logo to remove." };
    await tx.update(pitchForms).set({ logoFileId: null, updatedAt: new Date() }).where(eq(pitchForms.workspaceId, workspaceId));
    const replacedKey = await dropCurrentLogo(tx, workspaceId, form.logoFileId, null);
    await recordAudit(
      {
        workspaceId,
        actorType: "user",
        actorId: userId,
        action: "pitch_form.logo_remove",
        targetType: "pitch_form",
        targetId: workspaceId,
        meta: { fileId: form.logoFileId },
      },
      tx,
    );
    return { ok: true, replacedKey };
  });
}

/**
 * Deletes a replaced logo's stored object after its file row is gone. Nothing points at the
 * object any more, so a storage failure leaves an orphan to log, not a broken form.
 */
export async function deleteReplacedLogo(storageKey: string | null): Promise<void> {
  if (!storageKey) return;
  try {
    await deleteObject(storageKey);
  } catch (error) {
    console.error(`Could not delete the replaced logo object ${storageKey}`, error);
  }
}
