import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { files } from "@/db/schema";
import { createUploadUrl, deleteObject, headObject, readHead } from "@/lib/storage";
import { checkUpload, storedFileMatchesType, UploadRejected, type UploadPurpose } from "@/lib/upload-rules";

export { UPLOAD_RULES, UploadRejected, type UploadPurpose } from "@/lib/upload-rules";

/** Bytes already stored for a workspace and purpose, counting ready and pending files. */
export async function storedBytes(workspaceId: string, purpose: UploadPurpose): Promise<number> {
  const [row] = await getDb()
    .select({ total: sql<number>`coalesce(sum(${files.sizeBytes}), 0)::bigint` })
    .from(files)
    .where(and(eq(files.workspaceId, workspaceId), eq(files.purpose, purpose)));
  return Number(row?.total ?? 0);
}

/**
 * Registers a pending file and returns a presigned URL for the browser to PUT the bytes.
 * Callers authorize the workspace and check plan limits first.
 */
export async function beginUpload(input: {
  workspaceId: string;
  userId: string;
  purpose: UploadPurpose;
  filename: string;
  contentType: string;
  sizeBytes: number;
}): Promise<{ fileId: string; uploadUrl: string }> {
  checkUpload(input.purpose, input.contentType, input.sizeBytes);
  const fileId = crypto.randomUUID();
  const safeName = input.filename.replace(/[^\w.\-]+/g, "_").slice(-120) || "file";
  const storageKey = `workspaces/${input.workspaceId}/${input.purpose}/${fileId}/${safeName}`;
  await getDb().insert(files).values({
    id: fileId,
    workspaceId: input.workspaceId,
    purpose: input.purpose,
    storageKey,
    filename: input.filename.slice(0, 200),
    contentType: input.contentType,
    sizeBytes: input.sizeBytes,
    uploadedBy: input.userId,
  });
  return { fileId, uploadUrl: await createUploadUrl(storageKey, input.contentType, input.sizeBytes) };
}

/**
 * Confirms the browser's upload: the object exists, its size matches and its signature
 * matches the declared type. Rejected files are deleted from storage.
 */
export async function finishUpload(workspaceId: string, fileId: string): Promise<typeof files.$inferSelect> {
  const db = getDb();
  const [file] = await db
    .select()
    .from(files)
    .where(and(eq(files.id, fileId), eq(files.workspaceId, workspaceId)))
    .limit(1);
  if (!file) throw new UploadRejected("That upload was not found. Try again.");
  if (file.status === "ready") return file;

  const head = await headObject(file.storageKey);
  const reject = async (reason: string) => {
    await deleteObject(file.storageKey);
    await db.update(files).set({ status: "rejected", rejectReason: reason }).where(eq(files.id, file.id));
    throw new UploadRejected(reason);
  };
  if (!head) throw new UploadRejected("The upload didn’t finish. Try again.");
  if (head.size !== file.sizeBytes) await reject("The uploaded file didn’t match what was expected. Try again.");

  if (!(await storedFileMatchesType(file.contentType, (bytes) => readHead(file.storageKey, bytes)))) {
    await reject("That file’s contents don’t match its type. Export it again and upload the new file.");
  }

  const [ready] = await db.update(files).set({ status: "ready" }).where(eq(files.id, file.id)).returning();
  return ready!;
}
