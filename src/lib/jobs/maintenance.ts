import "server-only";
import { and, eq, lt } from "drizzle-orm";
import { getDb } from "@/db";
import { files, rateLimits } from "@/db/schema";
import { deleteObject } from "@/lib/storage";

const DAY_MS = 86_400_000;

/**
 * Daily housekeeping: uploads that were started but never finished (the browser closed or
 * the upload failed) are removed from storage and the database after a day, and rate-limit
 * windows older than a day are dropped.
 */
export async function sweepStaleData(now: Date = new Date()): Promise<{ abandonedUploads: number; rateLimitWindows: number }> {
  const db = getDb();
  const cutoff = new Date(now.getTime() - DAY_MS);

  const abandoned = await db
    .select({ id: files.id, storageKey: files.storageKey })
    .from(files)
    .where(and(eq(files.status, "pending"), lt(files.createdAt, cutoff)))
    .limit(500);
  for (const file of abandoned) {
    // Deleting a key that was never written succeeds in S3, so this is safe either way.
    await deleteObject(file.storageKey);
    await db.delete(files).where(eq(files.id, file.id));
  }

  const removed = await db
    .delete(rateLimits)
    .where(lt(rateLimits.windowStart, cutoff))
    .returning({ key: rateLimits.key });

  return { abandonedUploads: abandoned.length, rateLimitWindows: removed.length };
}
