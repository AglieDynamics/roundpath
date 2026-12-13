import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { companyUpdates, deals, marks, portfolioCompanies, positions } from "@/db/schema";
import { companyUpdateResource, dealResource, markResource, positionResource } from "@/lib/api/resources";
import type { DealStage } from "@/lib/taxonomy";
import { emitWebhookEvent } from "./emit";

/**
 * Portfolio webhook events, shared by the app's actions and the public API. Call each after the
 * change has committed: it reads the row back as the API shows it and queues the deliveries.
 */

/** deal.stage_changed; `previousStage` is null when the deal was just created. */
export async function emitDealStageChanged(workspaceId: string, dealId: string, previousStage: DealStage | null): Promise<void> {
  const [deal] = await getDb()
    .select()
    .from(deals)
    .where(and(eq(deals.id, dealId), eq(deals.workspaceId, workspaceId)))
    .limit(1);
  if (deal) await emitWebhookEvent(workspaceId, "deal.stage_changed", { deal: dealResource(deal), previousStage });
}

/** position.marked, with the position's full mark history and the new mark. */
export async function emitPositionMarked(workspaceId: string, positionId: string, markId: string): Promise<void> {
  const db = getDb();
  const [row] = await db
    .select({ position: positions, companyName: portfolioCompanies.name })
    .from(positions)
    .innerJoin(portfolioCompanies, eq(portfolioCompanies.id, positions.companyId))
    .where(and(eq(positions.id, positionId), eq(positions.workspaceId, workspaceId)))
    .limit(1);
  if (!row) return;
  const history = await db
    .select()
    .from(marks)
    .where(eq(marks.positionId, positionId))
    .orderBy(desc(marks.markedOn), desc(marks.createdAt));
  const mark = history.find((m) => m.id === markId);
  if (!mark) return;
  await emitWebhookEvent(workspaceId, "position.marked", {
    position: positionResource(row.position, row.companyName, history),
    mark: markResource(mark),
  });
}

/** update.received, when a portfolio company posts a new monthly update. */
export async function emitUpdateReceived(workspaceId: string, updateId: string): Promise<void> {
  const [row] = await getDb()
    .select({ update: companyUpdates })
    .from(companyUpdates)
    .innerJoin(portfolioCompanies, eq(portfolioCompanies.id, companyUpdates.companyId))
    .where(and(eq(companyUpdates.id, updateId), eq(portfolioCompanies.workspaceId, workspaceId)))
    .limit(1);
  if (row) await emitWebhookEvent(workspaceId, "update.received", { update: companyUpdateResource(row.update) });
}
