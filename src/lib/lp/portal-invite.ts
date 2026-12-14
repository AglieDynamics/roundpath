import "server-only";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { lps, workspaces } from "@/db/schema";
import { safeEqual, sha256Hex } from "@/lib/crypto";
import { isInviteToken } from "./rules";

export type PortalInvite = {
  lpId: string;
  lpName: string;
  email: string;
  invitedAt: Date;
  workspaceId: string;
  managerName: string;
  tokenHash: string;
};

/**
 * The open portal invite behind a token, or null. Only the token's SHA-256 is stored; the
 * lookup is by hash and the match is confirmed in constant time. Accepting clears the hash,
 * so a token works once.
 */
export async function findPortalInvite(token: string): Promise<PortalInvite | null> {
  if (!isInviteToken(token)) return null;
  const hash = sha256Hex(token);
  const [row] = await getDb()
    .select({
      lpId: lps.id,
      lpName: lps.name,
      email: lps.email,
      invitedAt: lps.invitedAt,
      workspaceId: lps.workspaceId,
      managerName: workspaces.name,
      tokenHash: lps.inviteTokenHash,
    })
    .from(lps)
    .innerJoin(workspaces, eq(workspaces.id, lps.workspaceId))
    .where(eq(lps.inviteTokenHash, hash))
    .limit(1);
  if (!row?.tokenHash || !row.invitedAt || !safeEqual(row.tokenHash, hash)) return null;
  return { ...row, invitedAt: row.invitedAt, tokenHash: row.tokenHash };
}
