import "server-only";
import { and, count, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { integrationConnections, raiseInvestors } from "@/db/schema";
import { recordAudit, type AuditEvent } from "@/lib/audit";
import { decrypt, encrypt } from "@/lib/crypto";
import { MAIL_CLIENTS } from "./clients";
import { ProviderError } from "./errors";
import type { RevokeResult } from "./notices";
import { MAIL_PROVIDERS, type MailProvider } from "./providers";
import { enqueueMailSync } from "./sync-queue";
import { expiresAtFrom, needsRefresh, type TokenResponse } from "./tokens";

/**
 * Mailbox connections: one per person per workspace, Gmail or Outlook. Tokens are stored
 * encrypted (AES-256-GCM, APP_ENCRYPTION_KEY), decrypted only for a provider call, and never
 * returned to pages or logged.
 */

const c = integrationConnections;
const isMailbox = () => inArray(c.provider, [...MAIL_PROVIDERS]);

export type MailboxStatus = (typeof c.status.enumValues)[number];

/** What the connections page shows: no tokens. */
export type MailboxSummary = {
  id: string;
  provider: MailProvider;
  address: string;
  label: string | null;
  status: MailboxStatus;
  lastError: string | null;
  lastSyncedAt: Date | null;
  connectedAt: Date;
};

/** A connection as the sync job loads it, tokens still encrypted. */
export type MailboxConnection = {
  id: string;
  workspaceId: string;
  userId: string;
  provider: MailProvider;
  address: string;
  accessTokenEnc: string;
  refreshTokenEnc: string | null;
  expiresAt: Date | null;
  status: MailboxStatus;
  syncCursor: Record<string, string> | null;
};

type AuditContext = Pick<AuditEvent, "actorType" | "actorId" | "ip" | "userAgent">;

function asMailProvider(provider: (typeof c.provider.enumValues)[number]): MailProvider {
  if (provider === "hubspot") throw new Error("Not a mailbox connection");
  return provider;
}

export const mailboxColumns = {
  id: c.id,
  workspaceId: c.workspaceId,
  userId: c.userId,
  provider: c.provider,
  address: c.accountId,
  accessTokenEnc: c.accessTokenEnc,
  refreshTokenEnc: c.refreshTokenEnc,
  expiresAt: c.expiresAt,
  status: c.status,
  syncCursor: c.syncCursor,
};

/** The person's mailbox in this workspace, if they connected one. */
export async function findMailbox(workspaceId: string, userId: string): Promise<MailboxSummary | null> {
  const [row] = await getDb()
    .select({
      id: c.id,
      provider: c.provider,
      address: c.accountId,
      label: c.accountLabel,
      status: c.status,
      lastError: c.lastError,
      lastSyncedAt: c.lastSyncedAt,
      connectedAt: c.createdAt,
    })
    .from(c)
    .where(and(eq(c.workspaceId, workspaceId), eq(c.userId, userId), isMailbox()))
    .limit(1);
  return row ? { ...row, provider: asMailProvider(row.provider) } : null;
}

/** Investors on the board with a contact email: the addresses a sync can match. */
export async function countInvestorEmails(workspaceId: string): Promise<number> {
  const [row] = await getDb()
    .select({ n: count() })
    .from(raiseInvestors)
    .where(and(eq(raiseInvestors.workspaceId, workspaceId), isNotNull(raiseInvestors.contactEmail)));
  return row?.n ?? 0;
}

async function loadOwnMailbox(workspaceId: string, userId: string): Promise<MailboxConnection | null> {
  const [row] = await getDb()
    .select(mailboxColumns)
    .from(c)
    .where(and(eq(c.workspaceId, workspaceId), eq(c.userId, userId), isMailbox()))
    .limit(1);
  return row ? { ...row, provider: asMailProvider(row.provider) } : null;
}

export type SaveMailboxInput = {
  workspaceId: string;
  userId: string;
  provider: MailProvider;
  address: string;
  label: string | null;
  tokens: TokenResponse & { refresh_token: string };
  scopes: string[];
  audit: AuditContext;
};

/**
 * Stores a newly authorized mailbox and queues its first sync. Reconnecting the same
 * provider replaces the tokens and clears the error; a different address starts the sync
 * over. Refused while the person has the other provider's mailbox connected here.
 */
export async function saveMailbox(input: SaveMailboxInput): Promise<{ ok: true; id: string } | { ok: false; reason: "one_mailbox" }> {
  const now = new Date();
  return getDb().transaction(async (tx) => {
    // Two callbacks for the same person and workspace (two tabs) take turns.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`mailbox:${input.workspaceId}:${input.userId}`}, 0))`);
    const existing = await tx
      .select({ id: c.id, provider: c.provider, address: c.accountId })
      .from(c)
      .where(and(eq(c.workspaceId, input.workspaceId), eq(c.userId, input.userId), isMailbox()));
    if (existing.some((row) => row.provider !== input.provider)) return { ok: false, reason: "one_mailbox" } as const;

    const values = {
      accountId: input.address,
      accountLabel: input.label,
      scopes: input.scopes,
      accessTokenEnc: encrypt(input.tokens.access_token),
      refreshTokenEnc: encrypt(input.tokens.refresh_token),
      expiresAt: expiresAtFrom(input.tokens.expires_in, now),
      status: "active" as const,
      lastError: null,
    };
    // At most one row is left: the unique index allows one per provider, and only this provider remains.
    const same = existing[0];
    let id: string;
    if (same) {
      const sameAddress = same.address === input.address;
      await tx
        .update(c)
        .set({ ...values, ...(sameAddress ? {} : { syncCursor: null, lastSyncedAt: null }) })
        .where(eq(c.id, same.id));
      id = same.id;
    } else {
      const [created] = await tx
        .insert(c)
        .values({ workspaceId: input.workspaceId, userId: input.userId, provider: input.provider, ...values })
        .returning({ id: c.id });
      if (!created) throw new Error("Mailbox connection was not saved");
      id = created.id;
    }

    await recordAudit(
      {
        ...input.audit,
        workspaceId: input.workspaceId,
        action: same ? "mail_connection.reconnect" : "mail_connection.connect",
        targetType: "integration_connection",
        targetId: id,
        meta: { provider: input.provider, mailbox: input.address },
      },
      tx,
    );
    await enqueueMailSync(id, tx);
    return { ok: true, id } as const;
  });
}

async function revokeAtProvider(connection: MailboxConnection): Promise<RevokeResult> {
  const revoke = MAIL_CLIENTS[connection.provider].revoke;
  if (!revoke) return "manual";
  // Revoking the refresh token ends the whole grant; the access token alone is the fallback.
  const token = decrypt(connection.refreshTokenEnc ?? connection.accessTokenEnc);
  try {
    await revoke(token);
    return "revoked";
  } catch (error) {
    if (error instanceof ProviderError) return "not_confirmed";
    throw error;
  }
}

/** Revokes the grant where the provider supports it, then deletes the connection and its tokens. */
async function removeConnection(connection: MailboxConnection, action: string, audit: AuditContext): Promise<RevokeResult> {
  const revoke = await revokeAtProvider(connection);
  await getDb().transaction(async (tx) => {
    await tx.delete(c).where(eq(c.id, connection.id));
    await recordAudit(
      {
        ...audit,
        workspaceId: connection.workspaceId,
        action,
        targetType: "integration_connection",
        targetId: connection.id,
        meta: { provider: connection.provider, mailbox: connection.address, revoke },
      },
      tx,
    );
  });
  return revoke;
}

/** The person disconnects their own mailbox. Null when there was none. */
export async function disconnectMailbox(
  workspaceId: string,
  userId: string,
  audit: AuditContext,
): Promise<{ provider: MailProvider; revoke: RevokeResult } | null> {
  const connection = await loadOwnMailbox(workspaceId, userId);
  if (!connection) return null;
  const revoke = await removeConnection(connection, "mail_connection.disconnect", audit);
  return { provider: connection.provider, revoke };
}

/** The connection's owner left the workspace: their mailbox stops feeding it. */
export async function removeDepartedMailbox(connection: MailboxConnection): Promise<void> {
  await removeConnection(connection, "mail_connection.remove", { actorType: "system", actorId: null });
}

/** Starts the person's sync over from 90 days back. False when there's no active mailbox. */
export async function rescanMailbox(workspaceId: string, userId: string): Promise<boolean> {
  const [row] = await getDb()
    .update(c)
    .set({ syncCursor: null })
    .where(and(eq(c.workspaceId, workspaceId), eq(c.userId, userId), isMailbox(), eq(c.status, "active")))
    .returning({ id: c.id });
  if (!row) return false;
  await enqueueMailSync(row.id);
  return true;
}

/**
 * Moves the sync position from `expected` to `next`. False when another run moved it first,
 * in which case this run stops: the other one owns the sync now.
 */
export async function advanceCursor(id: string, expected: Record<string, string> | null, next: Record<string, string> | null): Promise<boolean> {
  const rows = await getDb()
    .update(c)
    .set({ syncCursor: next })
    .where(and(eq(c.id, id), eq(c.status, "active"), expected === null ? isNull(c.syncCursor) : eq(c.syncCursor, expected)))
    .returning({ id: c.id });
  return rows.length === 1;
}

export async function recordSyncSuccess(id: string): Promise<void> {
  await getDb().update(c).set({ lastSyncedAt: new Date(), lastError: null }).where(and(eq(c.id, id), eq(c.status, "active")));
}

/** A failure the sync retries; the connection stays active and shows why. */
export async function recordSyncProblem(id: string, message: string): Promise<void> {
  await getDb().update(c).set({ lastError: message }).where(eq(c.id, id));
}

/** Revoked, expired or missing permission: syncing stops until the person reconnects. */
export async function markNeedsReconnect(id: string, message: string): Promise<void> {
  await getDb().update(c).set({ status: "needs_reconnect", lastError: message }).where(eq(c.id, id));
}

export type TokenSession = {
  /** Runs a provider call with a fresh access token, refreshing once if the provider says it's no longer valid. */
  run: <T>(call: (accessToken: string) => Promise<T>) => Promise<T>;
};

/**
 * Access for one sync run: refreshes before expiry and stores the new tokens encrypted.
 * Parallel calls share one refresh, and a token refused right after a refresh is final.
 */
export function tokenSession(connection: MailboxConnection): TokenSession {
  let accessToken = decrypt(connection.accessTokenEnc);
  let expiresAt = connection.expiresAt;
  let refreshToken = connection.refreshTokenEnc ? decrypt(connection.refreshTokenEnc) : null;
  let refreshed = false;
  let inFlight: Promise<void> | null = null;

  const renew = async () => {
    if (!refreshToken) throw new ProviderError("auth", null, "No refresh token is stored for this mailbox");
    const now = new Date();
    const tokens = await MAIL_CLIENTS[connection.provider].refresh(refreshToken);
    accessToken = tokens.access_token;
    expiresAt = expiresAtFrom(tokens.expires_in, now);
    refreshToken = tokens.refresh_token ?? refreshToken;
    refreshed = true;
    await getDb()
      .update(c)
      .set({ accessTokenEnc: encrypt(accessToken), refreshTokenEnc: encrypt(refreshToken), expiresAt })
      .where(eq(c.id, connection.id));
  };
  const refresh = () => {
    inFlight ??= renew().finally(() => {
      inFlight = null;
    });
    return inFlight;
  };

  return {
    async run(call) {
      if (needsRefresh(expiresAt, new Date())) await refresh();
      const used = accessToken;
      try {
        return await call(used);
      } catch (error) {
        if (!(error instanceof ProviderError) || error.failure !== "auth") throw error;
        // Another call may have refreshed already; otherwise refresh once and try again.
        if (used === accessToken) {
          if (refreshed) throw error;
          await refresh();
        }
        return call(accessToken);
      }
    },
  };
}
