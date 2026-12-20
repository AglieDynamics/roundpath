import "server-only";
import { and, countDistinct, eq, inArray, sql } from "drizzle-orm";
import { headers } from "next/headers";
import type { z } from "zod";
import { getDb, type Tx } from "@/db";
import { deals, integrationConnections, integrationRecords, user } from "@/db/schema";
import { auditAs, type Actor } from "@/lib/api/actor";
import { sandboxOwner } from "@/lib/api/sandbox";
import { loadWorkspaceAccess } from "@/lib/api/workspace-access";
import { decrypt, encrypt } from "@/lib/crypto";
import { canUse } from "@/lib/entitlements";
import { clientIp } from "@/lib/http";
import { AuthorizationError, authorizeWorkspace, type WorkspaceContext } from "@/lib/session";
import { hubspotApi, refreshAccessToken, revokeRefreshToken, type HubspotRequest } from "./api";
import { dealRecordUrl, hubspotPaths } from "./config";
import { HubspotError, needsReconnect } from "./errors";
import { accountInfoFrom, readAccountInfo, readSyncSettings, toDealPipelines, withAccountInfo, withSyncSettings, type DealPipeline, type SyncSettings } from "./mapping";
import { pipelinesResponseSchema, type AccountDetails, type TokenResponse } from "./schemas";

/**
 * A workspace's HubSpot connection: who may manage it, its encrypted tokens and the session
 * that refreshes them, and its sync settings and counts. One connection per workspace.
 * Tokens are decrypted only to call HubSpot and never leave the server.
 */

export type HubspotConnection = typeof integrationConnections.$inferSelect;

const PROVIDER = "hubspot";
/** integration_records rows for a deal: local type "deal", one row per HubSpot object type. */
export const RECORD_LOCAL_TYPE = "deal";
export type RecordRemoteType = "company" | "deal" | "contact";

/** Refresh this long before the access token expires (HubSpot issues 30-minute tokens). */
const REFRESH_MARGIN_MS = 5 * 60_000;

const AUDIT = {
  connect: "hubspot.connect",
  disconnect: "hubspot.disconnect",
  settings: "hubspot.settings_change",
} as const;

type SettingsAuthorization = { ctx: WorkspaceContext; actor: Actor & { actorId: string } };

async function settingsActor(ctx: WorkspaceContext): Promise<SettingsAuthorization> {
  const h = await headers();
  return { ctx, actor: { actorType: "user", actorId: ctx.user.id, ip: clientIp(h), userAgent: h.get("user-agent") } };
}

/** Owner of an Investor Fund (API) investor workspace that isn't a sandbox, plus the audit actor. */
export async function authorizeHubspotSettings(slug: string): Promise<SettingsAuthorization> {
  const ctx = await authorizeWorkspace(slug, { role: "owner", feature: "api" });
  if (ctx.workspace.kind !== "investor") throw new AuthorizationError("HubSpot connects to investor workspaces.");
  if (await sandboxOwner(ctx.workspace.id)) throw new AuthorizationError("Connect HubSpot from the main workspace, not its sandbox.");
  return settingsActor(ctx);
}

/** Any owner of an investor workspace, on any plan, so access can always be withdrawn. */
export async function authorizeHubspotDisconnect(slug: string): Promise<SettingsAuthorization> {
  const ctx = await authorizeWorkspace(slug, { role: "owner" });
  if (ctx.workspace.kind !== "investor") throw new AuthorizationError("HubSpot connects to investor workspaces.");
  return settingsActor(ctx);
}

/** Jobs check the plan again: syncing stops when the workspace loses the API feature. */
export async function workspaceMaySync(workspaceId: string): Promise<boolean> {
  const loaded = await loadWorkspaceAccess(workspaceId);
  return loaded !== null && loaded.workspace.kind === "investor" && canUse(loaded.access, "api");
}

export async function findHubspotConnection(workspaceId: string): Promise<HubspotConnection | null> {
  const [row] = await getDb()
    .select()
    .from(integrationConnections)
    .where(and(eq(integrationConnections.workspaceId, workspaceId), eq(integrationConnections.provider, PROVIDER)))
    .limit(1);
  return row ?? null;
}

export async function findHubspotConnectionById(connectionId: string): Promise<HubspotConnection | null> {
  const [row] = await getDb()
    .select()
    .from(integrationConnections)
    .where(and(eq(integrationConnections.id, connectionId), eq(integrationConnections.provider, PROVIDER)))
    .limit(1);
  return row ?? null;
}

/** The connection when it is active and has a pipeline and stage mapping saved. */
export async function findSyncingConnection(workspaceId: string): Promise<(HubspotConnection & { settings: SyncSettings }) | null> {
  const connection = await findHubspotConnection(workspaceId);
  const settings = connection?.status === "active" ? readSyncSettings(connection.syncCursor) : null;
  return connection && settings ? { ...connection, settings } : null;
}

export type ConnectionSummary = HubspotConnection & { connectedByName: string | null };

export async function loadConnectionSummary(workspaceId: string): Promise<ConnectionSummary | null> {
  const [row] = await getDb()
    .select({ connection: integrationConnections, connectedByName: user.name })
    .from(integrationConnections)
    .leftJoin(user, eq(user.id, integrationConnections.userId))
    .where(and(eq(integrationConnections.workspaceId, workspaceId), eq(integrationConnections.provider, PROVIDER)))
    .limit(1);
  return row ? { ...row.connection, connectedByName: row.connectedByName } : null;
}

function tokenColumns(tokens: TokenResponse, now: Date) {
  return {
    accessTokenEnc: encrypt(tokens.access_token),
    refreshTokenEnc: encrypt(tokens.refresh_token),
    expiresAt: new Date(now.getTime() + tokens.expires_in * 1000),
  };
}

async function lockWorkspaceConnection(tx: Tx, workspaceId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`hubspot-connection:${workspaceId}`}, 0))`);
}

/**
 * Stores the connection after a successful OAuth callback. Reconnecting the same HubSpot
 * account keeps the settings and synced records; connecting a different account replaces the
 * old connection and forgets its records (they stay in the old account).
 */
export async function saveHubspotConnection(input: {
  workspaceId: string;
  userId: string;
  tokens: TokenResponse;
  account: AccountDetails;
  actor: Actor;
}): Promise<void> {
  const now = new Date();
  const accountId = String(input.account.portalId);
  const accountLabel = input.account.portalName?.trim() || input.account.uiDomain;
  await getDb().transaction(async (tx) => {
    await lockWorkspaceConnection(tx, input.workspaceId);
    const [existing] = await tx
      .select({ id: integrationConnections.id, accountId: integrationConnections.accountId, syncCursor: integrationConnections.syncCursor })
      .from(integrationConnections)
      .where(and(eq(integrationConnections.workspaceId, input.workspaceId), eq(integrationConnections.provider, PROVIDER)));
    const kept = existing?.accountId === accountId ? existing : null;
    const sameAccount = kept !== null;
    const values = {
      userId: input.userId,
      accountId,
      accountLabel,
      scopes: input.tokens.scopes ?? [],
      ...tokenColumns(input.tokens, now),
      status: "active" as const,
      lastError: null,
      syncCursor: withAccountInfo(kept?.syncCursor ?? null, accountInfoFrom(input.account)),
    };
    let connectionId: string;
    if (kept) {
      await tx.update(integrationConnections).set(values).where(eq(integrationConnections.id, kept.id));
      connectionId = kept.id;
    } else {
      if (existing) await tx.delete(integrationConnections).where(eq(integrationConnections.id, existing.id));
      const [created] = await tx
        .insert(integrationConnections)
        .values({ ...values, workspaceId: input.workspaceId, provider: PROVIDER })
        .returning({ id: integrationConnections.id });
      connectionId = created!.id;
    }
    await auditAs(
      input.actor,
      {
        workspaceId: input.workspaceId,
        action: AUDIT.connect,
        targetType: "integration_connection",
        targetId: connectionId,
        meta: { provider: PROVIDER, portalId: accountId, reconnect: sameAccount, replacedPortalId: existing && !sameAccount ? existing.accountId : null },
      },
      tx,
    );
  });
}

/**
 * Revokes the connection's refresh token at HubSpot, ending RoundPath's access to the account.
 * Best-effort, since the connection is deleted either way: false when HubSpot didn't confirm,
 * and the owner can still uninstall the app in HubSpot.
 */
export async function revokeHubspotGrant(connection: Pick<HubspotConnection, "id" | "refreshTokenEnc">): Promise<boolean> {
  if (!connection.refreshTokenEnc) return false;
  try {
    await revokeRefreshToken(decrypt(connection.refreshTokenEnc));
    return true;
  } catch (error) {
    // A HubSpot refusal is reported through the result; anything else is a fault worth a log line.
    if (!(error instanceof HubspotError)) console.error("A HubSpot grant could not be revoked", { connectionId: connection.id }, error);
    return false;
  }
}

/**
 * Revokes the access, then removes the connection and RoundPath's record of what it synced.
 * Data in HubSpot stays. Null when there was no connection.
 */
export async function deleteHubspotConnection(workspaceId: string, actor: Actor): Promise<{ revoked: boolean } | null> {
  const connection = await findHubspotConnection(workspaceId);
  if (!connection) return null;
  const revoked = await revokeHubspotGrant(connection);
  const removed = await getDb().transaction(async (tx) => {
    const [row] = await tx
      .delete(integrationConnections)
      .where(eq(integrationConnections.id, connection.id))
      .returning({ id: integrationConnections.id, accountId: integrationConnections.accountId });
    if (!row) return false;
    await auditAs(
      actor,
      {
        workspaceId,
        action: AUDIT.disconnect,
        targetType: "integration_connection",
        targetId: row.id,
        meta: { provider: PROVIDER, portalId: row.accountId, revoked },
      },
      tx,
    );
    return true;
  });
  return removed ? { revoked } : null;
}

/** Before workspaces are deleted: revokes their HubSpot grants. Returns how many HubSpot confirmed. */
export async function revokeHubspotGrants(workspaceIds: readonly string[]): Promise<{ revoked: number; notConfirmed: number }> {
  const tally = { revoked: 0, notConfirmed: 0 };
  if (workspaceIds.length === 0) return tally;
  const rows = await getDb()
    .select({ id: integrationConnections.id, refreshTokenEnc: integrationConnections.refreshTokenEnc })
    .from(integrationConnections)
    .where(and(inArray(integrationConnections.workspaceId, [...workspaceIds]), eq(integrationConnections.provider, PROVIDER)));
  for (const row of rows) {
    if (await revokeHubspotGrant(row)) tally.revoked += 1;
    else tally.notConfirmed += 1;
  }
  return tally;
}

/** Saves the pipeline and stage mapping. Runs inside the caller's transaction. */
export async function saveSyncSettings(
  tx: Tx,
  connection: HubspotConnection,
  settings: SyncSettings,
  change: { actor: Actor; backfill: boolean },
): Promise<void> {
  await tx
    .update(integrationConnections)
    .set({ syncCursor: withSyncSettings(connection.syncCursor, settings), lastError: null })
    .where(eq(integrationConnections.id, connection.id));
  await auditAs(
    change.actor,
    {
      workspaceId: connection.workspaceId,
      action: AUDIT.settings,
      targetType: "integration_connection",
      targetId: connection.id,
      meta: { provider: PROVIDER, pipelineId: settings.pipelineId, stages: settings.stages, backfill: change.backfill },
    },
    tx,
  );
}

export async function markNeedsReconnect(connectionId: string, message: string): Promise<void> {
  await getDb()
    .update(integrationConnections)
    .set({ status: "needs_reconnect", lastError: message })
    .where(eq(integrationConnections.id, connectionId));
}

export async function recordSyncError(connectionId: string, message: string): Promise<void> {
  await getDb().update(integrationConnections).set({ lastError: message }).where(eq(integrationConnections.id, connectionId));
}

export async function recordSyncSuccess(connectionId: string, at: Date): Promise<void> {
  await getDb()
    .update(integrationConnections)
    .set({ lastSyncedAt: at, lastError: null })
    .where(and(eq(integrationConnections.id, connectionId), eq(integrationConnections.status, "active")));
}

export type HubspotSession = { request<T>(request: HubspotRequest, schema: z.ZodType<T>): Promise<T> };

/**
 * Calls HubSpot as the connection. The access token is refreshed when it has under five
 * minutes left, and once more after a 401. A refused refresh, a second 401 or a missing
 * permission sets the connection to needs_reconnect with the reason in plain words.
 */
export function hubspotSession(connection: HubspotConnection): HubspotSession {
  let accessToken: string | null = null;
  let refreshed = false;

  async function stopOnAuthFailure(error: unknown): Promise<unknown> {
    if (error instanceof HubspotError && needsReconnect(error.failure)) await markNeedsReconnect(connection.id, error.plain);
    return error;
  }

  async function refresh(): Promise<string> {
    if (!connection.refreshTokenEnc) {
      throw await stopOnAuthFailure(new HubspotError("unauthorized", "the connection has no refresh token"));
    }
    let tokens: TokenResponse;
    try {
      tokens = await refreshAccessToken(decrypt(connection.refreshTokenEnc));
    } catch (error) {
      throw await stopOnAuthFailure(error);
    }
    const columns = tokenColumns(tokens, new Date());
    await getDb().update(integrationConnections).set(columns).where(eq(integrationConnections.id, connection.id));
    refreshed = true;
    accessToken = tokens.access_token;
    return accessToken;
  }

  async function currentToken(): Promise<string> {
    if (accessToken) return accessToken;
    const fresh = connection.expiresAt && connection.expiresAt.getTime() - Date.now() > REFRESH_MARGIN_MS;
    if (!fresh) return refresh();
    accessToken = decrypt(connection.accessTokenEnc);
    return accessToken;
  }

  return {
    async request(request, schema) {
      try {
        return await hubspotApi(await currentToken(), request, schema);
      } catch (error) {
        const retryWithNewToken = error instanceof HubspotError && error.failure === "unauthorized" && !refreshed;
        if (!retryWithNewToken) throw await stopOnAuthFailure(error);
      }
      try {
        return await hubspotApi(await refresh(), request, schema);
      } catch (error) {
        throw await stopOnAuthFailure(error);
      }
    },
  };
}

/** The account's live deal pipelines, for the settings page and to check a saved mapping. */
export async function loadDealPipelines(session: HubspotSession): Promise<DealPipeline[]> {
  return toDealPipelines(await session.request({ method: "GET", path: hubspotPaths.dealPipelines }, pipelinesResponseSchema));
}

export type SyncStats = { deals: number; syncedDeals: number; companies: number; contacts: number };

export async function countDeals(workspaceId: string): Promise<number> {
  const [row] = await getDb().select({ n: sql<number>`count(*)::int` }).from(deals).where(eq(deals.workspaceId, workspaceId));
  return row?.n ?? 0;
}

/** Deals in the workspace and how many are in HubSpot (deleted deals don't count). */
export async function loadSyncStats(connection: HubspotConnection): Promise<SyncStats> {
  const [total, counts] = await Promise.all([
    countDeals(connection.workspaceId),
    getDb()
      .select({ remoteType: integrationRecords.remoteType, n: countDistinct(integrationRecords.remoteId) })
      .from(integrationRecords)
      .innerJoin(deals, and(eq(sql`${deals.id}::text`, integrationRecords.localId), eq(deals.workspaceId, connection.workspaceId)))
      .where(and(eq(integrationRecords.connectionId, connection.id), eq(integrationRecords.localType, RECORD_LOCAL_TYPE)))
      .groupBy(integrationRecords.remoteType),
  ]);
  const count = (type: RecordRemoteType) => counts.find((row) => row.remoteType === type)?.n ?? 0;
  return { deals: total, syncedDeals: count("deal"), companies: count("company"), contacts: count("contact") };
}

/** The deal's page in HubSpot, or null when the deal hasn't been synced. */
export async function findHubspotDealUrl(workspaceId: string, dealId: string): Promise<string | null> {
  const [row] = await getDb()
    .select({ portalId: integrationConnections.accountId, syncCursor: integrationConnections.syncCursor, remoteId: integrationRecords.remoteId })
    .from(integrationConnections)
    .innerJoin(
      integrationRecords,
      and(
        eq(integrationRecords.connectionId, integrationConnections.id),
        eq(integrationRecords.localType, RECORD_LOCAL_TYPE),
        eq(integrationRecords.localId, dealId),
        eq(integrationRecords.remoteType, "deal"),
      ),
    )
    .where(and(eq(integrationConnections.workspaceId, workspaceId), eq(integrationConnections.provider, PROVIDER)))
    .limit(1);
  if (!row) return null;
  return dealRecordUrl({ uiDomain: readAccountInfo(row.syncCursor).uiDomain, portalId: row.portalId, dealId: row.remoteId });
}
