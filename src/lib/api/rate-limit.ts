import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { rateLimits } from "@/db/schema";
import { limitState, windowStartFor, type LimitState } from "./rate-window";

/** Counts one request in a fixed window (rate_limits table) and says whether it is allowed. */
export async function hitRateLimit(key: string, limit: number, windowMs: number, now: Date = new Date()): Promise<LimitState> {
  const [row] = await getDb()
    .insert(rateLimits)
    .values({ key, windowStart: windowStartFor(now, windowMs), count: 1 })
    .onConflictDoUpdate({
      target: [rateLimits.key, rateLimits.windowStart],
      set: { count: sql`${rateLimits.count} + 1` },
    })
    .returning({ count: rateLimits.count });
  return limitState(row?.count ?? 1, limit, now, windowMs);
}
