import "server-only";
import { and, asc, eq, gt } from "drizzle-orm";
import { z } from "zod";
import { getDb, type Tx } from "@/db";
import { deals } from "@/db/schema";
import { enqueueJob, type JobRegistry } from "@/lib/jobs/queue";
import { findHubspotConnectionById, findSyncingConnection, workspaceMaySync } from "./connection";
import { readSyncSettings } from "./mapping";
import { syncDealToHubspot } from "./sync";

/** HubSpot background work: one job per deal to send, and a backfill that queues them all. */

export const HUBSPOT_SYNC_DEAL_JOB = "hubspot.sync_deal";
export const HUBSPOT_BACKFILL_JOB = "hubspot.backfill";

const BACKFILL_PAGE = 200;

const syncDealPayload = z.object({ connectionId: z.uuid(), dealId: z.uuid() });
const backfillPayload = z.object({ connectionId: z.uuid() });

/** While a deal's sync is queued or running, asking again adds nothing; the running job re-reads the deal. */
function enqueueDealJob(connectionId: string, dealId: string, tx?: Tx): Promise<void> {
  return enqueueJob(HUBSPOT_SYNC_DEAL_JOB, { connectionId, dealId }, { dedupeKey: `${HUBSPOT_SYNC_DEAL_JOB}:${connectionId}:${dealId}`, tx });
}

/**
 * Sends a created, edited or moved deal to HubSpot in the background. Does nothing when the
 * workspace has no active HubSpot connection with a stage mapping.
 */
export async function enqueueHubspotDealSync(workspaceId: string, dealId: string): Promise<void> {
  const connection = await findSyncingConnection(workspaceId);
  if (connection) await enqueueDealJob(connection.id, dealId);
}

/** Queues a sync of every deal in the workspace. Pass the transaction that saves the settings. */
export async function enqueueHubspotBackfill(connectionId: string, tx: Tx): Promise<void> {
  await enqueueJob(HUBSPOT_BACKFILL_JOB, { connectionId }, { dedupeKey: `${HUBSPOT_BACKFILL_JOB}:${connectionId}`, tx });
}

/** Pages through the workspace's deals by id and queues one sync job for each. */
async function backfill(connectionId: string): Promise<void> {
  const connection = await findHubspotConnectionById(connectionId);
  if (!connection || connection.status !== "active" || !readSyncSettings(connection.syncCursor)) return;
  if (!(await workspaceMaySync(connection.workspaceId))) return;
  let after: string | null = null;
  for (;;) {
    const page: { id: string }[] = await getDb()
      .select({ id: deals.id })
      .from(deals)
      .where(after ? and(eq(deals.workspaceId, connection.workspaceId), gt(deals.id, after)) : eq(deals.workspaceId, connection.workspaceId))
      .orderBy(asc(deals.id))
      .limit(BACKFILL_PAGE);
    for (const deal of page) await enqueueDealJob(connection.id, deal.id);
    const last = page.at(-1);
    if (!last || page.length < BACKFILL_PAGE) return;
    after = last.id;
  }
}

export const hubspotJobHandlers: JobRegistry = {
  [HUBSPOT_SYNC_DEAL_JOB]: async (payload) => {
    const { connectionId, dealId } = syncDealPayload.parse(payload);
    await syncDealToHubspot(connectionId, dealId);
  },
  [HUBSPOT_BACKFILL_JOB]: async (payload) => {
    await backfill(backfillPayload.parse(payload).connectionId);
  },
};
