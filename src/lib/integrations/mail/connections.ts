import "server-only";
import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { integrationConnections, raiseInvestors } from "@/db/schema";
import { recordAudit, type AuditEvent } from "@/lib/audit";
import { decrypt, encrypt } from "@/lib/crypto";
import { MAIL_CLIENTS } from "./clients";
import { ProviderError } from "./errors";
import { boardAddresses, matchAddressChange, type BoardAddress } from "./match-addresses";
import type { RevokeResult } from "./notices";
import { MAIL_PROVIDERS, type MailProvider } from "./providers";
import { enqueueMailRescan, enqueueMailSync } from "./sync-queue";
import { expiresAtFrom, needsRefresh, type TokenResponse } from "./tokens";

/**
 * Mailbox connections: one per person per workspace, Gmail or Outlook. Tokens are stored
 * encrypted (AES-256-GCM, APP_ENCRYPTION_KEY), decrypted only for a provider call, and never
 * returned to pages or logged. A mailbox logs mail only with the investor addresses its owner
 * confirmed (match_addresses).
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
  /** Investor addresses the owner confirmed for logging. */
  matchAddresses: string[];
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
  matchAddresses: string[];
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
  matchAddresses: c.matchAddresses,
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
      matchAddresses: c.matchAddresses,
    })
    .from(c)
    .where(and(eq(c.workspaceId, workspaceId), eq(c.userId, userId), isMailbox()))
    .limit(1);
  return row ? { ...row, provider: asMailProvider(row.provider) } : null;
}

/** The board's investor contact addresses, each with whether the mailbox's owner confirmed it. */
export async function loadBoardAddresses(workspaceId: string, confirmed: readonly string[]): Promise<BoardAddress[]> {
  const rows = await getDb()
    .select({ name: raiseInvestors.name, contactEmail: raiseInvestors.contactEmail })
    .from(raiseInvestors)
    .where(and(eq(raiseInvestors.workspaceId, workspaceId), isNotNull(raiseInvestors.contactEmail)))
    .orderBy(asc(raiseInvestors.name));
  return boardAddresses(rows, confirmed);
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
    // One mailbox per person per workspace (a unique index), and it is with this provider.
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

/** A revoke for a deletion: the rows go either way, so an unexpected failure is logged and counted, not raised. */
async function revokeBeforeDeletion(connection: MailboxConnection): Promise<RevokeResult> {
  try {
    return await revokeAtProvider(connection);
  } catch (error) {
    console.error("A mailbox grant could not be revoked before its deletion", { connectionId: connection.id }, error);
    return "not_confirmed";
  }
}

/**
 * Before the person's account is deleted: revokes the grants of their mailboxes, where the
 * provider allows it. Only theirs, never a workspace's other members': Google revokes the whole
 * grant of a Google account, which may also feed a mailbox connected in another workspace.
 * Returns how each revoke went.
 */
export async function revokeMailboxGrants(userId: string): Promise<Record<RevokeResult, number>> {
  const tally: Record<RevokeResult, number> = { revoked: 0, not_confirmed: 0, manual: 0 };
  const rows = await getDb()
    .select(mailboxColumns)
    .from(c)
    .where(and(eq(c.userId, userId), isMailbox()));
  for (const row of rows) tally[await revokeBeforeDeletion({ ...row, provider: asMailProvider(row.provider) })] += 1;
  return tally;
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
  await enqueueMailRescan(row.id);
  return true;
}

export type MatchAddressesOutcome =
  | { ok: true; added: number; removed: number; rescan: boolean }
  | { ok: false; reason: "no_mailbox" | "not_allowed" };

/**
 * The mailbox's owner chooses which board addresses it logs mail with. Newly confirmed ones
 * start the sync over from 90 days back (once reconnected, if it needs that), so earlier mail
 * with them is logged too. Removing is always allowed; adding needs `mayAdd`.
 */
export async function saveMatchAddresses(input: {
  workspaceId: string;
  userId: string;
  chosen: readonly string[];
  mayAdd: boolean;
  audit: AuditContext;
}): Promise<MatchAddressesOutcome> {
  return getDb().transaction(async (tx) => {
    const [connection] = await tx
      .select({ id: c.id, provider: c.provider, status: c.status, matchAddresses: c.matchAddresses })
      .from(c)
      .where(and(eq(c.workspaceId, input.workspaceId), eq(c.userId, input.userId), isMailbox()))
      .for("update");
    if (!connection) return { ok: false, reason: "no_mailbox" } as const;
    const board = await tx
      .select({ contactEmail: raiseInvestors.contactEmail })
      .from(raiseInvestors)
      .where(and(eq(raiseInvestors.workspaceId, input.workspaceId), isNotNull(raiseInvestors.contactEmail)));
    const change = matchAddressChange({ current: connection.matchAddresses, chosen: input.chosen, board: board.map((row) => row.contactEmail) });
    if (change.added.length > 0 && !input.mayAdd) return { ok: false, reason: "not_allowed" } as const;
    if (change.added.length === 0 && change.removed.length === 0) return { ok: true, added: 0, removed: 0, rescan: false } as const;

    const readAgain = change.added.length > 0;
    await tx
      .update(c)
      .set({ matchAddresses: change.next, ...(readAgain ? { syncCursor: null } : {}) })
      .where(eq(c.id, connection.id));
    await recordAudit(
      {
        ...input.audit,
        workspaceId: input.workspaceId,
        action: "mail_connection.match_addresses_change",
        targetType: "integration_connection",
        targetId: connection.id,
        meta: { provider: connection.provider, added: change.added, removed: change.removed },
      },
      tx,
    );
    const rescan = readAgain && connection.status === "active";
    if (rescan) await enqueueMailRescan(connection.id, tx);
    return { ok: true, added: change.added.length, removed: change.removed.length, rescan } as const;
  });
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

/** The connection was disconnected or stopped while a run held its tokens: the run stops. */
export class MailboxGone extends Error {
  constructor() {
    super("The mailbox was disconnected or stopped during the sync");
    this.name = "MailboxGone";
  }
}

/**
 * Access for one sync run: refreshes before expiry and stores the new tokens encrypted.
 * Parallel calls share one refresh, and a token refused right after a refresh is final.
 * A refresh is stored only over the tokens this run loaded (compare-and-set on the stored
 * ciphertext): if a reconnect or another run stored newer ones meanwhile, the refresh is
 * dropped and the run carries on with those.
 */
export function tokenSession(connection: MailboxConnection): TokenSession {
  let accessToken = decrypt(connection.accessTokenEnc);
  let expiresAt = connection.expiresAt;
  let refreshToken = connection.refreshTokenEnc ? decrypt(connection.refreshTokenEnc) : null;
  /** The stored access token's ciphertext these tokens match; every token write changes it. */
  let storedAccessTokenEnc = connection.accessTokenEnc;
  let refreshed = false;
  let inFlight: Promise<void> | null = null;

  const adoptStoredTokens = async () => {
    const [current] = await getDb()
      .select({ accessTokenEnc: c.accessTokenEnc, refreshTokenEnc: c.refreshTokenEnc, expiresAt: c.expiresAt })
      .from(c)
      .where(and(eq(c.id, connection.id), eq(c.status, "active")));
    if (!current) throw new MailboxGone();
    storedAccessTokenEnc = current.accessTokenEnc;
    accessToken = decrypt(current.accessTokenEnc);
    refreshToken = current.refreshTokenEnc ? decrypt(current.refreshTokenEnc) : null;
    expiresAt = current.expiresAt;
  };

  const renew = async () => {
    if (!refreshToken) throw new ProviderError("auth", null, "No refresh token is stored for this mailbox");
    const now = new Date();
    const tokens = await MAIL_CLIENTS[connection.provider].refresh(refreshToken);
    const next = {
      accessTokenEnc: encrypt(tokens.access_token),
      refreshTokenEnc: encrypt(tokens.refresh_token ?? refreshToken),
      expiresAt: expiresAtFrom(tokens.expires_in, now),
    };
    const written = await getDb()
      .update(c)
      .set(next)
      .where(and(eq(c.id, connection.id), eq(c.accessTokenEnc, storedAccessTokenEnc)))
      .returning({ id: c.id });
    refreshed = true;
    if (written.length === 0) {
      await adoptStoredTokens();
      return;
    }
    storedAccessTokenEnc = next.accessTokenEnc;
    accessToken = tokens.access_token;
    refreshToken = tokens.refresh_token ?? refreshToken;
    expiresAt = next.expiresAt;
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
