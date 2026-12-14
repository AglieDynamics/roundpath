import "server-only";
import { and, asc, desc, eq, gte, sql } from "drizzle-orm";
import { type Db, getDb } from "@/db";
import { companyUpdates, deals, portfolioCompanies, positions, vehicles } from "@/db/schema";
import { env } from "@/lib/env";
import { absoluteUrl } from "@/lib/http";
import type { CompanyStage } from "@/lib/taxonomy";

export type CompanyRow = {
  id: string;
  name: string;
  website: string | null;
  sector: string | null;
  stage: CompanyStage | null;
  country: string | null;
  founderEmail: string | null;
  updateSlug: string;
  updatesEnabled: boolean;
  lastReminderAt: Date | null;
  createdAt: Date;
  /** Positions in this company, converted ones included. */
  positions: number;
};

export type UpdateRow = {
  id: string;
  companyId: string;
  period: string;
  currency: string;
  mrr: number | null;
  burn: number | null;
  cash: number | null;
  runwayMonths: number | null;
  headcount: number | null;
  highlights: string | null;
  asks: string | null;
  submittedByEmail: string | null;
  submittedAt: Date;
};

/** `$count` qualifies the correlated columns; a raw `sql` subquery here compared each position with itself. */
const companyColumns = (db: Db) => ({
  id: portfolioCompanies.id,
  name: portfolioCompanies.name,
  website: portfolioCompanies.website,
  sector: portfolioCompanies.sector,
  stage: portfolioCompanies.stage,
  country: portfolioCompanies.country,
  founderEmail: portfolioCompanies.founderEmail,
  updateSlug: portfolioCompanies.updateSlug,
  updatesEnabled: portfolioCompanies.updatesEnabled,
  lastReminderAt: portfolioCompanies.lastReminderAt,
  createdAt: portfolioCompanies.createdAt,
  positions: db.$count(positions, eq(positions.companyId, portfolioCompanies.id)),
});

export async function listCompanies(workspaceId: string): Promise<CompanyRow[]> {
  const db = getDb();
  return db
    .select(companyColumns(db))
    .from(portfolioCompanies)
    .where(eq(portfolioCompanies.workspaceId, workspaceId))
    .orderBy(asc(portfolioCompanies.name));
}

/** One of the workspace's companies, or null when the id isn't theirs. */
export async function findCompany(workspaceId: string, companyId: string): Promise<CompanyRow | null> {
  const db = getDb();
  const [row] = await db
    .select(companyColumns(db))
    .from(portfolioCompanies)
    .where(and(eq(portfolioCompanies.id, companyId), eq(portfolioCompanies.workspaceId, workspaceId)))
    .limit(1);
  return row ?? null;
}

/** Founder updates for the workspace's companies (or one company), newest month first. */
export async function listCompanyUpdates(
  workspaceId: string,
  filter: { companyId?: string; sincePeriod?: string } = {},
): Promise<UpdateRow[]> {
  return getDb()
    .select({
      id: companyUpdates.id,
      companyId: companyUpdates.companyId,
      period: companyUpdates.period,
      currency: companyUpdates.currency,
      mrr: companyUpdates.mrr,
      burn: companyUpdates.burn,
      cash: companyUpdates.cash,
      runwayMonths: companyUpdates.runwayMonths,
      headcount: companyUpdates.headcount,
      highlights: companyUpdates.highlights,
      asks: companyUpdates.asks,
      submittedByEmail: companyUpdates.submittedByEmail,
      submittedAt: companyUpdates.submittedAt,
    })
    .from(companyUpdates)
    .innerJoin(portfolioCompanies, eq(portfolioCompanies.id, companyUpdates.companyId))
    .where(
      and(
        eq(portfolioCompanies.workspaceId, workspaceId),
        filter.companyId ? eq(companyUpdates.companyId, filter.companyId) : undefined,
        filter.sincePeriod ? gte(companyUpdates.period, filter.sincePeriod) : undefined,
      ),
    )
    .orderBy(desc(companyUpdates.period));
}

/** The no-login link a founder uses to post monthly updates. */
export function updateLinkUrl(updateSlug: string): string {
  return absoluteUrl(`/u/${updateSlug}`, env.APP_URL);
}

export type HoldingsPreview = {
  /** The workspace's portfolio companies, or its pipeline deals when it has none yet. */
  companies: { name: string; detail: string | null }[];
  source: "companies" | "deals" | "none";
  vehicles: { name: string; currency: string }[];
};

const PREVIEW_ROWS = 6;

/** The investor's own companies (or deals) and vehicles, to preview Portfolio behind the paywall. */
export async function loadHoldingsPreview(workspaceId: string): Promise<HoldingsPreview> {
  const db = getDb();
  const [companies, vehicleRows] = await Promise.all([
    db
      .select({ name: portfolioCompanies.name, detail: portfolioCompanies.sector })
      .from(portfolioCompanies)
      .where(eq(portfolioCompanies.workspaceId, workspaceId))
      .orderBy(asc(portfolioCompanies.name))
      .limit(PREVIEW_ROWS),
    db
      .select({ name: vehicles.name, currency: vehicles.currency })
      .from(vehicles)
      .where(eq(vehicles.workspaceId, workspaceId))
      .orderBy(asc(vehicles.createdAt)),
  ]);
  if (companies.length > 0) return { companies, source: "companies", vehicles: vehicleRows };

  const pipeline = await db
    .select({ name: deals.companyName, stage: deals.stage })
    .from(deals)
    .where(eq(deals.workspaceId, workspaceId))
    .orderBy(sql`case when ${deals.stage} = 'closed' then 0 else 1 end`, desc(deals.updatedAt))
    .limit(PREVIEW_ROWS);
  return {
    companies: pipeline.map((d) => ({ name: d.name, detail: d.stage === "closed" ? "Closed deal" : "In your pipeline" })),
    source: pipeline.length > 0 ? "deals" : "none",
    vehicles: vehicleRows,
  };
}
