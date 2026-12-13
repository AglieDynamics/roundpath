import "server-only";
import { and, eq, sql, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { getDb } from "@/db";
import { ApiError } from "./errors";
import { decodeCursor } from "./pagination";

/**
 * Keyset pagination for "newest first" lists: rows strictly before the cursor row on
 * (sortColumn, id), compared in the database at full timestamp precision.
 */
export function beforeRow(table: PgTable, sortColumn: PgColumn, idColumn: PgColumn, anchorId: string): SQL {
  return sql`(${sortColumn}, ${idColumn}) < (select ${sortColumn}, ${idColumn} from ${table} where ${idColumn} = ${anchorId})`;
}

/**
 * The row id behind a cursor, checked to belong to the same workspace (so a cursor from
 * elsewhere is refused rather than silently paging someone else's timeline). Null without a cursor.
 */
export async function cursorAnchor(
  cursor: string | undefined,
  table: PgTable,
  idColumn: PgColumn,
  workspaceColumn: PgColumn,
  workspaceId: string,
): Promise<string | null> {
  if (cursor === undefined) return null;
  const id = decodeCursor(cursor);
  if (id) {
    const [row] = await getDb()
      .select({ id: idColumn })
      .from(table)
      .where(and(eq(idColumn, id), eq(workspaceColumn, workspaceId)))
      .limit(1);
    if (row) return id;
  }
  throw new ApiError("invalid_request", "That cursor isn’t valid. Start again without one.", [{ field: "cursor", message: "Unknown cursor" }]);
}
