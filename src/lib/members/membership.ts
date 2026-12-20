import "server-only";
import { and, asc, count, desc, eq, gt, isNull } from "drizzle-orm";
import { getDb, type Db, type Tx } from "@/db";
import { user, workspaceInvites, workspaceMembers, workspaces } from "@/db/schema";
import { randomToken, sha256Hex } from "@/lib/crypto";
import { env } from "@/lib/env";
import { absoluteUrl } from "@/lib/http";
import { enqueueJob } from "@/lib/jobs/queue";
import { INVITE_TTL_DAYS, MEMBER_ROLES, ROLE_LABEL, type Role } from "./rules";

export type SeatUsage = { members: number; pendingInvites: number };

/** Members, plus invites that still reserve a seat (not accepted, not expired). */
export async function seatUsage(workspaceId: string, now: Date, db: Db | Tx = getDb()): Promise<SeatUsage> {
  const [members] = await db
    .select({ n: count() })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.workspaceId, workspaceId));
  const [pending] = await db
    .select({ n: count() })
    .from(workspaceInvites)
    .where(
      and(
        eq(workspaceInvites.workspaceId, workspaceId),
        isNull(workspaceInvites.acceptedAt),
        gt(workspaceInvites.expiresAt, now),
      ),
    );
  return { members: members?.n ?? 0, pendingInvites: pending?.n ?? 0 };
}

export type MemberListItem = { userId: string; name: string; email: string; role: Role; joinedAt: Date };

/** Members with their name and email: owners first, then members, then viewers, by name. */
export async function listMembers(workspaceId: string): Promise<MemberListItem[]> {
  const rows = await getDb()
    .select({
      userId: workspaceMembers.userId,
      name: user.name,
      email: user.email,
      role: workspaceMembers.role,
      joinedAt: workspaceMembers.createdAt,
    })
    .from(workspaceMembers)
    .innerJoin(user, eq(user.id, workspaceMembers.userId))
    .where(eq(workspaceMembers.workspaceId, workspaceId))
    .orderBy(asc(user.name));
  return rows.sort((a, b) => MEMBER_ROLES.indexOf(a.role) - MEMBER_ROLES.indexOf(b.role));
}

export type InviteListItem = {
  id: string;
  email: string;
  role: Role;
  expiresAt: Date;
  invitedByName: string;
};

/** Invites not yet accepted (pending and expired), newest first. */
export async function listOpenInvites(workspaceId: string): Promise<InviteListItem[]> {
  return getDb()
    .select({
      id: workspaceInvites.id,
      email: workspaceInvites.email,
      role: workspaceInvites.role,
      expiresAt: workspaceInvites.expiresAt,
      invitedByName: user.name,
    })
    .from(workspaceInvites)
    .innerJoin(user, eq(user.id, workspaceInvites.invitedBy))
    .where(and(eq(workspaceInvites.workspaceId, workspaceId), isNull(workspaceInvites.acceptedAt)))
    .orderBy(desc(workspaceInvites.createdAt));
}

/** Locks the workspace row so a seat check and the write that follows it can't race. */
export async function lockWorkspace(tx: Tx, workspaceId: string): Promise<void> {
  await tx.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, workspaceId)).for("update");
}

/** The workspace's owners, locked until the transaction ends. */
export async function lockOwnerIds(tx: Tx, workspaceId: string): Promise<string[]> {
  const rows = await tx
    .select({ userId: workspaceMembers.userId })
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.role, "owner")))
    .for("update");
  return rows.map((r) => r.userId);
}

/** A new invite token. Only its SHA-256 hash is stored; the token itself goes in the email. */
export function newInviteToken(): { token: string; tokenHash: string } {
  const token = randomToken(32);
  return { token, tokenHash: sha256Hex(token) };
}

/** Queues the invite email with the accept link. */
export async function sendInviteEmail(invite: {
  to: string;
  token: string;
  role: Role;
  workspaceName: string;
  inviterName: string;
}): Promise<void> {
  const url = absoluteUrl(`/invite/${invite.token}`, env.APP_URL);
  await enqueueJob("email.send", {
    to: invite.to,
    subject: `${invite.inviterName} invited you to ${invite.workspaceName} on RoundPath`,
    text: [
      "Hi,",
      `${invite.inviterName} invited you to join ${invite.workspaceName} on RoundPath with ${ROLE_LABEL[invite.role].toLowerCase()} access.`,
      `Accept the invite:\n${url}`,
      `The link works for ${INVITE_TTL_DAYS} days. Sign in, or create an account, with this email address (${invite.to}) to accept it.`,
      "If you weren’t expecting this, you can ignore this email.",
    ].join("\n\n"),
  });
}

export type InviteDetails = {
  id: string;
  workspaceId: string;
  workspaceName: string;
  workspaceSlug: string;
  email: string;
  role: Role;
  expiresAt: Date;
  acceptedAt: Date | null;
  inviterName: string;
};

/** The invite behind an emailed token, looked up by the token's hash. */
export async function findInviteByToken(token: string): Promise<InviteDetails | null> {
  const [row] = await getDb()
    .select({
      id: workspaceInvites.id,
      workspaceId: workspaceInvites.workspaceId,
      workspaceName: workspaces.name,
      workspaceSlug: workspaces.slug,
      email: workspaceInvites.email,
      role: workspaceInvites.role,
      expiresAt: workspaceInvites.expiresAt,
      acceptedAt: workspaceInvites.acceptedAt,
      inviterName: user.name,
    })
    .from(workspaceInvites)
    .innerJoin(workspaces, eq(workspaces.id, workspaceInvites.workspaceId))
    .innerJoin(user, eq(user.id, workspaceInvites.invitedBy))
    .where(eq(workspaceInvites.tokenHash, sha256Hex(token)))
    .limit(1);
  return row ?? null;
}
