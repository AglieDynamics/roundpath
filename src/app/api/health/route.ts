import { sql } from "drizzle-orm";
import { connection, NextResponse } from "next/server";
import { getDb } from "@/db";

/** A health check that hangs longer than this counts as down. */
const DB_TIMEOUT_MS = 5_000;

/** Whether the database answers a trivial query in time. Failures are logged, never returned. */
async function databaseAnswers(): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`No answer within ${DB_TIMEOUT_MS} ms`)), DB_TIMEOUT_MS);
  });
  try {
    await Promise.race([getDb().execute(sql`select 1`), timeout]);
    return true;
  } catch (error) {
    console.error("Health check: the database did not answer", error);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Uptime check for monitors and the post-deploy smoke test: no sign-in, never cached, and
 * nothing in the body beyond up or down (no versions, hosts or errors). 503 when the
 * database doesn't answer.
 */
export async function GET() {
  await connection();
  const db = await databaseAnswers();
  return NextResponse.json(
    { ok: db, db: db ? "ok" : "unavailable" },
    { status: db ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
