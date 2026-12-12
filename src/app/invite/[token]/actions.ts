"use server";

import { and, count, eq, isNull } from "drizzle-orm";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { subscriptions, workspaceInvites, workspaceMembers } from "@/db/schema";
import { fail, ok, toActionError, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { computeAccess } from "@/lib/entitlements";
import { findInviteByToken, lockWorkspace } from "@/lib/members/membership";
import { hasFreeSeat, INVITE_PROBLEM_COPY, inviteProblem, inviteTokenSchema } from "@/lib/members/rules";
import { getCurrentUser } from "@/lib/session";

/**
 * Accepts an invite for the signed-in person: the invite must be theirs (same email), not
 * expired and not used, and the workspace needs a free seat. Then opens the workspace.
 */
export async function acceptInviteAction(token: string): Promise<ActionResult> {
  let slug: string;
  try {
    const user = await getCurrentUser();
    if (!user) return fail("Your session has ended. Sign in again.");
    const parsed = inviteTokenSchema.safeParse(token);
    const invite = parsed.success ? await findInviteByToken(parsed.data) : null;
    if (!invite) return fail(INVITE_PROBLEM_COPY.not_found.body);
    const now = new Date();
    const problem = inviteProblem(invite, user.email, now);
    if (problem) return fail(INVITE_PROBLEM_COPY[problem].body);

    const result = await getDb().transaction(async (tx): Promise<ActionResult> => {
      await lockWorkspace(tx, invite.workspaceId);
      const [membership] = await tx
        .select({ role: workspaceMembers.role })
        .from(workspaceMembers)
        .where(and(eq(workspaceMembers.workspaceId, invite.workspaceId), eq(workspaceMembers.userId, user.id)))
        .limit(1);

      if (!membership) {
        const [sub] = await tx.select().from(subscriptions).where(eq(subscriptions.workspaceId, invite.workspaceId)).limit(1);
        const [members] = await tx
          .select({ n: count() })
          .from(workspaceMembers)
          .where(eq(workspaceMembers.workspaceId, invite.workspaceId));
        if (!hasFreeSeat(computeAccess(sub ?? null, now).seats, members?.n ?? 0)) {
          return fail(
            `${invite.workspaceName} has no free seats right now. Ask an owner to add a seat or free one up, then open this link again.`,
          );
        }
      }

      const [claimed] = await tx
        .update(workspaceInvites)
        .set({ acceptedAt: now })
        .where(and(eq(workspaceInvites.id, invite.id), isNull(workspaceInvites.acceptedAt)))
        .returning({ id: workspaceInvites.id });
      if (!claimed) return fail(INVITE_PROBLEM_COPY.accepted.body);

      if (!membership) {
        await tx.insert(workspaceMembers).values({ workspaceId: invite.workspaceId, userId: user.id, role: invite.role });
      }
      await recordAudit(
        {
          workspaceId: invite.workspaceId,
          actorType: "user",
          actorId: user.id,
          action: "member.join",
          targetType: "workspace_invite",
          targetId: invite.id,
          meta: { role: membership?.role ?? invite.role, alreadyMember: Boolean(membership) },
        },
        tx,
      );
      return ok(null);
    });
    if (!result.ok) return result;
    slug = invite.workspaceSlug;
  } catch (error) {
    return toActionError(error);
  }
  redirect(`/w/${slug}`);
}
