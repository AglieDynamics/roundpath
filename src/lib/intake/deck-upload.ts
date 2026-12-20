import "server-only";
import { and, eq } from "drizzle-orm";
import { getDb, type Tx } from "@/db";
import { applications, files } from "@/db/schema";
import { hmacSha256Hex, safeEqual } from "@/lib/crypto";
import { env } from "@/lib/env";
import { finishUpload, UPLOAD_RULES, UploadRejected } from "@/lib/files";
import { createUploadUrl } from "@/lib/storage";
import { checkUpload } from "@/lib/upload-rules";

/**
 * Decks attached to pitch applications. They are stored in the receiving investor's
 * workspace (purpose "application_deck") with no uploading user: founders aren't signed in,
 * and API uploads come from a key. They stay private to that workspace.
 */

export const DECK_RULE = UPLOAD_RULES.application_deck;
const PURPOSE = "application_deck";

/**
 * Registers a pending deck file and returns the presigned PUT the browser (or the server, for
 * API uploads) sends the bytes to. Same storage layout as `beginUpload`, without a user.
 */
export async function registerDeckUpload(
  workspaceId: string,
  input: { filename: string; sizeBytes: number },
): Promise<{ fileId: string; uploadUrl: string }> {
  checkUpload(PURPOSE, "application/pdf", input.sizeBytes);
  const fileId = crypto.randomUUID();
  const safeName = input.filename.replace(/[^\w.\-]+/g, "_").slice(-120) || "deck.pdf";
  const storageKey = `workspaces/${workspaceId}/${PURPOSE}/${fileId}/${safeName}`;
  await getDb().insert(files).values({
    id: fileId,
    workspaceId,
    purpose: PURPOSE,
    storageKey,
    filename: input.filename.slice(0, 200),
    contentType: "application/pdf",
    sizeBytes: input.sizeBytes,
    uploadedBy: null,
  });
  return { fileId, uploadUrl: await createUploadUrl(storageKey, "application/pdf", input.sizeBytes) };
}

/**
 * Ties a public upload to the browser that started it: the submission must present this token
 * with the file id, so nobody can attach a deck someone else uploaded to the same form.
 */
export function deckUploadToken(workspaceId: string, fileId: string): string {
  return hmacSha256Hex(env.APP_ENCRYPTION_KEY, `application-deck:v1:${workspaceId}:${fileId}`);
}

export function deckUploadTokenValid(workspaceId: string, fileId: string, token: string): boolean {
  return safeEqual(token, deckUploadToken(workspaceId, fileId));
}

/** Stores deck bytes the server already holds (API uploads and URL fetches), verified like browser uploads. */
export async function storeDeckBytes(workspaceId: string, input: { filename: string; bytes: Buffer }): Promise<string> {
  const { fileId, uploadUrl } = await registerDeckUpload(workspaceId, { filename: input.filename, sizeBytes: input.bytes.length });
  const put = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": "application/pdf" },
    body: new Uint8Array(input.bytes),
  });
  if (!put.ok) throw new Error(`Storage refused the deck upload (${put.status})`);
  await finishUpload(workspaceId, fileId);
  return fileId;
}

/**
 * Verifies an uploaded deck: it belongs to the workspace, is an application deck and passes
 * the size and PDF checks. Throws UploadRejected with a plain-words reason.
 */
export async function verifyDeck(workspaceId: string, fileId: string): Promise<{ sizeBytes: number }> {
  const [file] = await getDb()
    .select({ purpose: files.purpose, status: files.status })
    .from(files)
    .where(and(eq(files.id, fileId), eq(files.workspaceId, workspaceId)))
    .limit(1);
  if (!file || file.purpose !== PURPOSE || file.status === "rejected") {
    throw new UploadRejected("We couldn’t find your deck. Upload it again.");
  }
  const ready = await finishUpload(workspaceId, fileId);
  return { sizeBytes: ready.sizeBytes };
}

/**
 * Inside the transaction that creates the application: locks the verified deck and makes sure
 * no other application has claimed it, so one upload can't be attached twice.
 */
export async function lockUnusedDeck(tx: Tx, workspaceId: string, fileId: string): Promise<void> {
  const [file] = await tx
    .select({ id: files.id })
    .from(files)
    .where(and(eq(files.id, fileId), eq(files.workspaceId, workspaceId), eq(files.status, "ready")))
    .for("update")
    .limit(1);
  if (!file) throw new UploadRejected("We couldn’t find your deck. Upload it again.");
  const [used] = await tx.select({ id: applications.id }).from(applications).where(eq(applications.deckFileId, fileId)).limit(1);
  if (used) throw new UploadRejected("This deck is already attached to an application. Upload it again to send a new one.");
}
