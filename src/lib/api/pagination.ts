/**
 * Cursor pagination. List endpoints return `{ data, nextCursor }`; pass `nextCursor` back as
 * `?cursor=` for the next page. A cursor is the opaque id of the last row returned, so pages
 * stay stable while new rows arrive. Pure.
 */
import { z } from "zod";

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

const CURSOR_PREFIX = "c1:";

export function encodeCursor(id: string): string {
  return Buffer.from(`${CURSOR_PREFIX}${id}`, "utf8").toString("base64url");
}

/** The row id behind a cursor, or null when the cursor isn't one of ours. */
export function decodeCursor(cursor: string): string | null {
  const decoded = Buffer.from(cursor, "base64url").toString("utf8");
  if (!decoded.startsWith(CURSOR_PREFIX)) return null;
  const id = decoded.slice(CURSOR_PREFIX.length);
  return z.uuid().safeParse(id).success ? id : null;
}

export const pageQuerySchema = z.object({
  limit: z.coerce
    .number("Use a whole number for limit")
    .int("Use a whole number for limit")
    .min(1, "Use a limit of at least 1")
    .max(MAX_PAGE_SIZE, `Use a limit of at most ${MAX_PAGE_SIZE}`)
    .default(DEFAULT_PAGE_SIZE),
  cursor: z.string().max(200).optional(),
});

/** Fetch one row more than the page size; this splits it into the page and the next cursor. */
export function toPage<T extends { id: string }>(rows: readonly T[], limit: number): { data: T[]; nextCursor: string | null } {
  const data = rows.slice(0, limit);
  const last = data.at(-1);
  return { data, nextCursor: rows.length > limit && last ? encodeCursor(last.id) : null };
}
