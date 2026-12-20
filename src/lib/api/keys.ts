import "server-only";
import { randomBytes } from "node:crypto";
import { and, desc, eq, isNull, lt, or } from "drizzle-orm";
import { z } from "zod";
import { getDb, type Tx } from "@/db";
import { apiKeys, user } from "@/db/schema";
import { randomToken, safeEqual, sha256Hex } from "@/lib/crypto";
import { auditAs, type Actor } from "./actor";
import { KEY_ENVS, formatApiKey, parseApiKey, type KeyEnv } from "./key-format";

/** Workspace API keys: created and revoked by owners, shown once, stored as a SHA-256 hash. */

export const KEY_NAME_MAX = 60;

export const createKeySchema = z.object({
  name: z.string().trim().min(1, "Name the key, e.g. “CRM sync”").max(KEY_NAME_MAX, `Keep the name under ${KEY_NAME_MAX} characters`),
  env: z.enum(KEY_ENVS, "Choose live or test"),
  canWrite: z.boolean(),
});

export type ApiKeySummary = {
  id: string;
  name: string;
  env: KeyEnv;
  prefix: string;
  canWrite: boolean;
  lastUsedAt: Date | null;
  createdAt: Date;
  createdByName: string | null;
};

const ALPHANUMERIC = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** Eight unbiased alphanumeric characters for the visible part of the key. */
function keyId(): string {
  let out = "";
  while (out.length < 8) {
    for (const byte of randomBytes(16)) {
      // 248 is the largest multiple of 62 under 256: rejecting above it keeps every character equally likely.
      if (byte < 248 && out.length < 8) out += ALPHANUMERIC[byte % 62];
    }
  }
  return out;
}

export async function listApiKeys(workspaceId: string): Promise<ApiKeySummary[]> {
  return getDb()
    .select({
      id: apiKeys.id,
      name: apiKeys.name,
      env: apiKeys.env,
      prefix: apiKeys.prefix,
      canWrite: apiKeys.canWrite,
      lastUsedAt: apiKeys.lastUsedAt,
      createdAt: apiKeys.createdAt,
      createdByName: user.name,
    })
    .from(apiKeys)
    .leftJoin(user, eq(user.id, apiKeys.createdBy))
    .where(and(eq(apiKeys.workspaceId, workspaceId), isNull(apiKeys.revokedAt)))
    .orderBy(desc(apiKeys.createdAt));
}

/** Creates a key and returns it in full, the only time it is ever available. */
export async function createApiKey(
  workspaceId: string,
  input: z.output<typeof createKeySchema>,
  actor: Actor,
): Promise<{ key: string; prefix: string }> {
  const { key, prefix } = formatApiKey(input.env, keyId(), randomToken(32));
  await getDb().transaction(async (tx) => {
    const [row] = await tx
      .insert(apiKeys)
      .values({
        workspaceId,
        name: input.name,
        env: input.env,
        prefix,
        keyHash: sha256Hex(key),
        canWrite: input.canWrite,
        createdBy: actor.actorType === "user" ? actor.actorId : null,
      })
      .returning({ id: apiKeys.id });
    if (!row) throw new Error("API key insert returned no row");
    await auditAs(
      actor,
      { workspaceId, action: "api_key.create", targetType: "api_key", targetId: row.id, meta: { prefix, env: input.env, canWrite: input.canWrite } },
      tx,
    );
  });
  return { key, prefix };
}

export async function revokeApiKey(workspaceId: string, id: string, actor: Actor): Promise<boolean> {
  return getDb().transaction(async (tx) => {
    const [row] = await tx
      .update(apiKeys)
      .set({ revokedAt: new Date() })
      .where(and(eq(apiKeys.id, id), eq(apiKeys.workspaceId, workspaceId), isNull(apiKeys.revokedAt)))
      .returning({ id: apiKeys.id, prefix: apiKeys.prefix });
    if (row) await auditAs(actor, { workspaceId, action: "api_key.revoke", targetType: "api_key", targetId: row.id, meta: { prefix: row.prefix } }, tx);
    return Boolean(row);
  });
}

/** Revokes every test key, e.g. when the sandbox they act on is deleted. */
export async function revokeTestKeys(tx: Tx, workspaceId: string): Promise<void> {
  await tx
    .update(apiKeys)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiKeys.workspaceId, workspaceId), eq(apiKeys.env, "test"), isNull(apiKeys.revokedAt)));
}

export type AuthenticatedKey = { id: string; workspaceId: string; env: KeyEnv; canWrite: boolean };

/**
 * The live key behind a presented token, or null. Keys are found by their public prefix and
 * the SHA-256 of the whole key is compared in constant time.
 */
export async function authenticateApiKey(token: string): Promise<AuthenticatedKey | null> {
  const parsed = parseApiKey(token);
  if (!parsed) return null;
  const candidates = await getDb()
    .select({ id: apiKeys.id, workspaceId: apiKeys.workspaceId, env: apiKeys.env, canWrite: apiKeys.canWrite, keyHash: apiKeys.keyHash })
    .from(apiKeys)
    .where(and(eq(apiKeys.prefix, parsed.prefix), isNull(apiKeys.revokedAt)));
  const hash = sha256Hex(token);
  const match = candidates.find((candidate) => safeEqual(candidate.keyHash, hash));
  return match ? { id: match.id, workspaceId: match.workspaceId, env: match.env, canWrite: match.canWrite } : null;
}

const LAST_USED_RESOLUTION_MS = 60_000;

/** Records use at most once a minute per key, so busy keys don't write on every request. */
export async function touchApiKey(id: string, now: Date = new Date()): Promise<void> {
  await getDb()
    .update(apiKeys)
    .set({ lastUsedAt: now })
    .where(
      and(
        eq(apiKeys.id, id),
        or(isNull(apiKeys.lastUsedAt), lt(apiKeys.lastUsedAt, new Date(now.getTime() - LAST_USED_RESOLUTION_MS))),
      ),
    );
}
