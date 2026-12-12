import "server-only";
import { asc, eq, max } from "drizzle-orm";
import { getDb } from "@/db";
import { companyUpdates, portfolioCompanies } from "@/db/schema";
import type { DealStage } from "@/lib/taxonomy";
import { loadDealCards, type DealCard } from "./deals";
import { isoDate } from "@/lib/format";
import { dealsAwaitingAction, stageCounts } from "./home-rules";
import { updateStatus } from "./updates-rules";

export type LateCompany = { id: string; name: string; latestPeriod: string | null };

export type PortfolioHome = {
  total: number;
  counts: Record<DealStage, number>;
  awaiting: DealCard[];
  lateUpdates: LateCompany[];
};

/** Portfolio companies whose monthly update is overdue, by the same rule as the Companies page. */
async function loadLateUpdates(workspaceId: string, today: string): Promise<LateCompany[]> {
  const rows = await getDb()
    .select({
      id: portfolioCompanies.id,
      name: portfolioCompanies.name,
      updatesEnabled: portfolioCompanies.updatesEnabled,
      createdAt: portfolioCompanies.createdAt,
      latestPeriod: max(companyUpdates.period),
    })
    .from(portfolioCompanies)
    .leftJoin(companyUpdates, eq(companyUpdates.companyId, portfolioCompanies.id))
    .where(eq(portfolioCompanies.workspaceId, workspaceId))
    .groupBy(portfolioCompanies.id)
    .orderBy(asc(portfolioCompanies.name));
  return rows
    .filter((c) => updateStatus({ updatesEnabled: c.updatesEnabled, addedOn: isoDate(c.createdAt), latestPeriod: c.latestPeriod }, today) === "overdue")
    .map(({ id, name, latestPeriod }) => ({ id, name, latestPeriod }));
}

/** Pipeline counts, deals needing action this week and late founder updates. `today` is YYYY-MM-DD. */
export async function loadPortfolioHome(workspaceId: string, today: string): Promise<PortfolioHome> {
  const [cards, lateUpdates] = await Promise.all([loadDealCards(workspaceId), loadLateUpdates(workspaceId, today)]);
  return { total: cards.length, counts: stageCounts(cards), awaiting: dealsAwaitingAction(cards, today), lateUpdates };
}
