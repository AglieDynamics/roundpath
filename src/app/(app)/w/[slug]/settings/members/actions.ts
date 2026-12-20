"use server";

import { and, eq, isNull, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb, type Tx } from "@/db";
import { user, workspaceInvites, workspaceMembers } from "@/db/schema";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { lockOwnerIds, lockWorkspace, newInviteToken, seatUsage, sendInviteEmail } from "@/lib/members/membership";
import {
  hasFreeSeat,
  inviteExpiresAt,
  inviteState,
  keepsAnOwner,
  MEMBER_ROLES,
  seatLimitMessage,
  type Role,
} from "@/lib/members/rules";
import { authorizeWorkspace, type WorkspaceContext } from "@/lib/session";

const LAST_OWNER = "Every workspace needs an owner. Make someone else an owner first.";

const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("Enter an email address, like ana@fund.vc")),
  role: z.enum(MEMBER_ROLES, "Choose a role"),
});
const inviteIdSchema = z.uuid();
const userIdSchema = z.string().min(1).max(200);
const roleChangeSchema = z.object({ userId: userIdSchema, role: z.enum(MEMBER_ROLES, "Choose a role") });

/** The seat-limit message if one more person doesn't fit, else null. Call inside the workspace lock. */
async function seatProblem(tx: Tx, ctx: WorkspaceContext, now: Date): Promise<string | null> {
  const seats = ctx.access.seats;
  if (seats == null) return null;
  const usage = await seatUsage(ctx.workspace.id, now, tx);
  return hasFreeSeat(seats, usage.members + usage.pendingInvites) ? null : seatLimitMessage(ctx.access.plan, seats);
}

function audit(ctx: WorkspaceContext, tx: Tx, action: string, target: { type: string; id: string }, meta?: Record<string, unknown>) {
  return recordAudit(
    {
      workspaceId: ctx.workspace.id,
      actorType: "user",
      actorId: ctx.user.id,
      action,
      targetType: target.type,
      targetId: target.id,
      meta,
    },
    tx,
  );
}

export type InviteInput = { email: string; role: string };

/**
 * Invites someone by email. Inviting an address that already has an invite sends a fresh
 * link instead of a second invite. Owners only; checks the seat limit.
 */
export async function inviteMemberAction(
  slug: string,
  input: InviteInput,
): Promise<ActionResult<{ email: string; resent: boolean }>> {
  try {
    const ctx = await authorizeWorkspace(slug, { role: "owner" });
    const parsed = inviteSchema.safeParse(input);
    if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
    const { email, role } = parsed.data;
    const now = new Date();
    const { token, tokenHash } = newInviteToken();
    const workspaceId = ctx.workspace.id;

    const result = await getDb().transaction(async (tx): Promise<ActionResult<{ resent: boolean }>> => {
      await lockWorkspace(tx, workspaceId);
      const [member] = await tx
        .select({ id: user.id })
        .from(workspaceMembers)
        .innerJoin(user, eq(user.id, workspaceMembers.userId))
        .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(sql`lower(${user.email})`, email)))
        .limit(1);
      if (member) return fail(`${email} is already a member.`, { email: "Already a member of this workspace" });

      const [existing] = await tx
        .select()
        .from(workspaceInvites)
        .where(
          and(
            eq(workspaceInvites.workspaceId, workspaceId),
            isNull(workspaceInvites.acceptedAt),
            eq(sql`lower(${workspaceInvites.email})`, email),
          ),
        )
        .limit(1);
      // A pending invite already holds a seat; a new or expired one needs a free seat.
      if (!existing || inviteState(existing, now) === "expired") {
        const problem = await seatProblem(tx, ctx, now);
        if (problem) return fail(problem);
      }

      const fields = { role, tokenHash, expiresAt: inviteExpiresAt(now), invitedBy: ctx.user.id };
      let inviteId: string;
      if (existing) {
        await tx.update(workspaceInvites).set(fields).where(eq(workspaceInvites.id, existing.id));
        inviteId = existing.id;
      } else {
        const [created] = await tx
          .insert(workspaceInvites)
          .values({ workspaceId, email, ...fields })
          .returning({ id: workspaceInvites.id });
        if (!created) throw new Error("Invite insert returned no row");
        inviteId = created.id;
      }
      await audit(ctx, tx, existing ? "member.invite_resend" : "member.invite", { type: "workspace_invite", id: inviteId }, { email, role });
      return ok({ resent: Boolean(existing) });
    });
    if (!result.ok) return result;

    await sendInviteEmail({ to: email, token, role, workspaceName: ctx.workspace.name, inviterName: ctx.user.name });
    refresh();
    return ok({ email, resent: result.data.resent });
  } catch (error) {
    return toActionError(error);
  }
}

/** Sends a fresh link for a pending or expired invite; the old link stops working. Owners only. */
export async function resendInviteAction(slug: string, inviteId: string): Promise<ActionResult<{ email: string }>> {
  try {
    const ctx = await authorizeWorkspace(slug, { role: "owner" });
    const id = inviteIdSchema.safeParse(inviteId);
    if (!id.success) return fail("This invite no longer exists.");
    const now = new Date();
    const { token, tokenHash } = newInviteToken();

    const result = await getDb().transaction(async (tx): Promise<ActionResult<{ email: string; role: Role }>> => {
      await lockWorkspace(tx, ctx.workspace.id);
      const [invite] = await tx
        .select()
        .from(workspaceInvites)
        .where(
          and(
            eq(workspaceInvites.id, id.data),
            eq(workspaceInvites.workspaceId, ctx.workspace.id),
            isNull(workspaceInvites.acceptedAt),
          ),
        )
        .limit(1);
      if (!invite) return fail("This invite was already accepted or revoked.");
      if (inviteState(invite, now) === "expired") {
        const problem = await seatProblem(tx, ctx, now);
        if (problem) return fail(problem);
      }
      await tx
        .update(workspaceInvites)
        .set({ tokenHash, expiresAt: inviteExpiresAt(now), invitedBy: ctx.user.id })
        .where(eq(workspaceInvites.id, invite.id));
      await audit(ctx, tx, "member.invite_resend", { type: "workspace_invite", id: invite.id }, { email: invite.email });
      return ok({ email: invite.email, role: invite.role });
    });
    if (!result.ok) return result;

    const { email, role } = result.data;
    await sendInviteEmail({ to: email, token, role, workspaceName: ctx.workspace.name, inviterName: ctx.user.name });
    refresh();
    return ok({ email });
  } catch (error) {
    return toActionError(error);
  }
}

/** Cancels a pending invite; its link stops working and its seat frees up. Owners only. */
export async function revokeInviteAction(slug: string, inviteId: string): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, { role: "owner" });
    const id = inviteIdSchema.safeParse(inviteId);
    if (!id.success) return fail("This invite no longer exists.");

    const revoked = await getDb().transaction(async (tx) => {
      const [row] = await tx
        .delete(workspaceInvites)
        .where(
          and(
            eq(workspaceInvites.id, id.data),
            eq(workspaceInvites.workspaceId, ctx.workspace.id),
            isNull(workspaceInvites.acceptedAt),
          ),
        )
        .returning({ id: workspaceInvites.id, email: workspaceInvites.email });
      if (row) await audit(ctx, tx, "member.invite_revoke", { type: "workspace_invite", id: row.id }, { email: row.email });
      return row ?? null;
    });
    if (!revoked) return fail("This invite was already accepted or revoked.");
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

export type RoleChangeInput = { userId: string; role: string };

/** Changes a member's role, never leaving the workspace without an owner. Owners only. */
export async function changeRoleAction(slug: string, input: RoleChangeInput): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, { role: "owner" });
    const parsed = roleChangeSchema.safeParse(input);
    if (!parsed.success) return fail("Choose a role.", zodFieldErrors(parsed.error));
    const { userId, role } = parsed.data;

    const result = await getDb().transaction(async (tx): Promise<ActionResult> => {
      const owners = await lockOwnerIds(tx, ctx.workspace.id);
      const [member] = await tx
        .select({ role: workspaceMembers.role })
        .from(workspaceMembers)
        .where(and(eq(workspaceMembers.workspaceId, ctx.workspace.id), eq(workspaceMembers.userId, userId)))
        .limit(1);
      if (!member) return fail("This person is no longer a member.");
      if (member.role === role) return ok(null);
      if (!keepsAnOwner(owners, userId, role)) return fail(LAST_OWNER);
      await tx
        .update(workspaceMembers)
        .set({ role })
        .where(and(eq(workspaceMembers.workspaceId, ctx.workspace.id), eq(workspaceMembers.userId, userId)));
      await audit(ctx, tx, "member.role_change", { type: "user", id: userId }, { from: member.role, to: role });
      return ok(null);
    });
    if (result.ok) refresh();
    return result;
  } catch (error) {
    return toActionError(error);
  }
}

/** Removes someone from the workspace. Owners only; use leave to remove yourself. */
export async function removeMemberAction(slug: string, userId: string): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, { role: "owner" });
    const id = userIdSchema.safeParse(userId);
    if (!id.success) return fail("This person is no longer a member.");
    if (id.data === ctx.user.id) return fail("To remove yourself, use Leave workspace.");

    const result = await getDb().transaction(async (tx): Promise<ActionResult> => {
      const owners = await lockOwnerIds(tx, ctx.workspace.id);
      if (!keepsAnOwner(owners, id.data, null)) return fail(LAST_OWNER);
      const [removed] = await tx
        .delete(workspaceMembers)
        .where(and(eq(workspaceMembers.workspaceId, ctx.workspace.id), eq(workspaceMembers.userId, id.data)))
        .returning({ role: workspaceMembers.role });
      if (!removed) return fail("This person is no longer a member.");
      await audit(ctx, tx, "member.remove", { type: "user", id: id.data }, { role: removed.role });
      return ok(null);
    });
    if (result.ok) refresh();
    return result;
  } catch (error) {
    return toActionError(error);
  }
}

/** Leaves the workspace. Anyone can leave except its last owner. */
export async function leaveWorkspaceAction(slug: string): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, { role: "viewer" });
    const result = await getDb().transaction(async (tx): Promise<ActionResult> => {
      const owners = await lockOwnerIds(tx, ctx.workspace.id);
      if (!keepsAnOwner(owners, ctx.user.id, null)) {
        return fail("You’re the only owner. Make someone else an owner before you leave.");
      }
      await tx
        .delete(workspaceMembers)
        .where(and(eq(workspaceMembers.workspaceId, ctx.workspace.id), eq(workspaceMembers.userId, ctx.user.id)));
      await audit(ctx, tx, "member.leave", { type: "user", id: ctx.user.id }, { role: ctx.role });
      return ok(null);
    });
    if (!result.ok) return result;
  } catch (error) {
    return toActionError(error);
  }
  redirect("/app");
}
