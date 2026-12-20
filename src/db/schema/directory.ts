import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { amount, createdAt, id } from "./columns";
import { companyStage, outcomeKind, outcomeSource } from "./enums";

/**
 * The public investor directory (18,554 funds, accelerators and angel networks),
 * loaded from data/investors.json by `pnpm db:seed:investors`.
 */
export const investors = pgTable(
  "investors",
  {
    /** Stable directory id, e.g. ORG-00002. */
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    type: text("type").notNull(),
    country: text("country"),
    region: text("region"),
    location: text("location"),
    website: text("website"),
    faviconUrl: text("favicon_url"),
    linkedinUrl: text("linkedin_url"),
    description: text("description"),
    /** Stage codes as in the source data: P,S,A,B,C,D,E (early),L (late),G (growth),I (pre-IPO). */
    stageCodes: text("stage_codes"),
    /** Sector labels from the fixed taxonomy in lib/taxonomy. */
    sectors: text("sectors").array().notNull().default([]),
    sectorFocusText: text("sector_focus_text"),
    generalist: boolean("generalist").notNull().default(false),
    investmentGeography: text("investment_geography"),
    chequeText: text("cheque_text"),
    chequeMinUsd: amount("cheque_min_usd"),
    chequeMaxUsd: amount("cheque_max_usd"),
    fundSizeText: text("fund_size_text"),
    fundSizeUsdM: real("fund_size_usd_m"),
    fundYear: integer("fund_year"),
    investmentCount: integer("investment_count"),
    canLead: boolean("can_lead"),
    sourceListCount: integer("source_list_count").notNull().default(1),
    /** Set when an investor opts out or is confirmed inactive (eligibility gate). */
    inactive: boolean("inactive").notNull().default(false),
    optedOut: boolean("opted_out").notNull().default(false),
    /** Intro capacity per round, set from the managing investor workspace's thesis. */
    capacityPerRound: integer("capacity_per_round"),
    /** Raw extra source fields kept for provenance. */
    extra: jsonb("extra").$type<Record<string, unknown>>(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("investors_country_idx").on(t.country), index("investors_type_idx").on(t.type)],
);

/**
 * Published outcome aggregates per investor (Matching Engine layers 4 and 5), written only by
 * the daily rollup and only for investors past the evidence threshold. Each figure is a band
 * floor (0, 5, 10, 25), never an exact count, and never content.
 */
export const investorStats = pgTable("investor_stats", {
  investorId: text("investor_id")
    .primaryKey()
    .references(() => investors.id, { onDelete: "cascade" }),
  intros: integer("intros").notNull().default(0),
  replies: integer("replies").notNull().default(0),
  meetings: integer("meetings").notNull().default(0),
  passes: integer("passes").notNull().default(0),
  investments: integer("investments").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Outcomes recorded on either side. Feeds Matching Engine layers 4 and 5 without
 * identifying content: no company name, deck or note, only coarse features.
 */
export const outcomes = pgTable(
  "outcomes",
  {
    id: id(),
    investorId: text("investor_id")
      .notNull()
      .references(() => investors.id, { onDelete: "cascade" }),
    kind: outcomeKind("kind").notNull(),
    source: outcomeSource("source").notNull(),
    stage: companyStage("stage"),
    sector: text("sector"),
    country: text("country"),
    matchScore: integer("match_score"),
    /** Hash of the originating record so the same event is never counted twice. */
    dedupeHash: text("dedupe_hash").notNull().unique(),
    /**
     * Keyed pseudonym (HMAC) of the independent party that recorded the outcome, distinct per
     * investor: counts distinct parties for the evidence threshold without revealing them.
     * Null while the outcome waits for the daily rollup to publish it; "uncounted" once
     * published from a contributor that isn't a party (trial, free or investor workspace).
     */
    contributorKey: text("contributor_key"),
    /** The day the event happened. */
    createdAt: createdAt(),
  },
  (t) => [index("outcomes_investor_idx").on(t.investorId, t.kind, t.createdAt)],
);

/** A person's saved investors (Free: 25). */
export const shortlistItems = pgTable(
  "shortlist_items",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    investorId: text("investor_id")
      .notNull()
      .references(() => investors.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("to_contact"),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.investorId] })],
);

/** The last Match profile a person ran, so Match and Raise CRM share one round definition. */
export const matchProfiles = pgTable("match_profiles", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  stage: companyStage("stage").notNull(),
  sectors: text("sectors").array().notNull().default([]),
  geography: text("geography"),
  roundSizeUsd: amount("round_size_usd"),
  keywords: text("keywords"),
  investorTypes: text("investor_types"),
  /** Match's "only firms with stage or sector data" filter. */
  onlyWithData: boolean("only_with_data").notNull().default(true),
  workspaceId: uuid("workspace_id"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
