/** Applies pending migrations from src/db/migrations. Run: pnpm db:migrate */
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");

const client = postgres(url, { max: 1 });
try {
  await migrate(drizzle(client), { migrationsFolder: "src/db/migrations" });
  console.log("Migrations applied.");
} finally {
  await client.end();
}
