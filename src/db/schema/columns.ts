import { numeric, timestamp, uuid } from "drizzle-orm/pg-core";

export const id = () => uuid("id").primaryKey().defaultRandom();

export const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/** Money and other decimal amounts in major units (e.g. euros), kept exact in Postgres. */
export const amount = (name: string) => numeric(name, { precision: 20, scale: 4, mode: "number" });

/** Percentages such as ownership, stored with four decimals (12.5 means 12.5%). */
export const percent = (name: string) => numeric(name, { precision: 9, scale: 4, mode: "number" });
