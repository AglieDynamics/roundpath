"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import {
  authorizeHubspotDisconnect,
  authorizeHubspotSettings,
  countDeals,
  deleteHubspotConnection,
  findHubspotConnection,
  hubspotSession,
  loadDealPipelines,
  saveSyncSettings,
} from "@/lib/integrations/hubspot/connection";
import { HubspotError } from "@/lib/integrations/hubspot/errors";
import { enqueueHubspotBackfill } from "@/lib/integrations/hubspot/jobs";
import { mappingProblems } from "@/lib/integrations/hubspot/mapping";
import { DEAL_STAGES } from "@/lib/taxonomy";

const hubspotId = z.string().trim().min(1, "Choose a HubSpot stage").max(100);

const settingsSchema = z.object({
  pipelineId: z.string().trim().min(1, "Choose a pipeline").max(100),
  stages: z.record(z.enum(DEAL_STAGES), hubspotId),
  backfill: z.boolean(),
});
export type HubspotSettingsInput = z.input<typeof settingsSchema>;

const NOT_CONNECTED = "HubSpot isn’t connected any more. Refresh the page.";

function problem(error: unknown) {
  if (error instanceof HubspotError) return fail(error.plain);
  return toActionError(error);
}

/**
 * Saves the HubSpot pipeline and the stage for each RoundPath stage, checked against the
 * account's live pipelines, and queues every deal when asked. Owners of Investor Fund
 * workspaces only.
 */
export async function saveHubspotSettingsAction(slug: string, input: HubspotSettingsInput): Promise<ActionResult<{ queued: number }>> {
  try {
    const { ctx, actor } = await authorizeHubspotSettings(slug);
    const parsed = settingsSchema.safeParse(input);
    if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
    const connection = await findHubspotConnection(ctx.workspace.id);
    if (!connection) return fail(NOT_CONNECTED);
    if (connection.status !== "active") return fail("Reconnect HubSpot before changing these settings.");

    const pipelines = await loadDealPipelines(hubspotSession(connection));
    const pipeline = pipelines.find((p) => p.id === parsed.data.pipelineId);
    if (!pipeline) {
      return fail("This pipeline is no longer in HubSpot. Refresh the page to see its pipelines.", { pipelineId: "Choose another pipeline" });
    }
    const missing = mappingProblems(pipeline, parsed.data.stages);
    if (missing.length > 0) {
      const fieldErrors = Object.fromEntries(missing.map((stage) => [`stages.${stage}`, "This stage isn’t in the pipeline any more"]));
      return fail("Some stages are no longer in the pipeline. Choose them again.", fieldErrors);
    }

    const settings = { pipelineId: pipeline.id, stages: parsed.data.stages };
    const { backfill } = parsed.data;
    await getDb().transaction(async (tx) => {
      await saveSyncSettings(tx, connection, settings, { actor, backfill });
      if (backfill) await enqueueHubspotBackfill(connection.id, tx);
    });
    const queued = backfill ? await countDeals(ctx.workspace.id) : 0;
    refresh();
    return ok({ queued });
  } catch (error) {
    return problem(error);
  }
}

/**
 * Revokes RoundPath's access, stops syncing and forgets what was synced. Everything already in
 * HubSpot stays there. Any owner may do this, on any plan, so access can always be withdrawn.
 */
export async function disconnectHubspotAction(slug: string): Promise<ActionResult<{ revoked: boolean }>> {
  try {
    const { ctx, actor } = await authorizeHubspotDisconnect(slug);
    const result = await deleteHubspotConnection(ctx.workspace.id, actor);
    if (!result) return fail(NOT_CONNECTED);
    refresh();
    return ok(result);
  } catch (error) {
    return problem(error);
  }
}
