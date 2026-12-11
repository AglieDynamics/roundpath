import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { env } from "@/lib/env";
import * as schema from "./schema";

function createDb() {
  const client = postgres(env.DATABASE_URL, {
    max: env.NODE_ENV === "production" ? 5 : 10,
    prepare: false,
  });
  return drizzle(client, { schema });
}

export type Db = ReturnType<typeof createDb>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

const globalForDb = globalThis as unknown as { roundpathDb?: Db };

/**
 * The database, connected on first use (not at import, so builds and pages that never
 * touch it need no DATABASE_URL). One pool per server instance; reused across hot reloads.
 */
export function getDb(): Db {
  globalForDb.roundpathDb ??= createDb();
  return globalForDb.roundpathDb;
}
