"use server";

import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { lps } from "@/db/schema";
import { fail, toActionError, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { findPortalInvite } from "@/lib/lp/portal-invite";
import { PORTAL_INVITE_COPY, portalInviteProblem } from "@/lib/lp/rules";
import { getCurrentUser } from "@/lib/session";

/**
 * Links the signed-in person to the LP the invite was sent to: the invite must be open, not
 * expired and addressed to their email. The token is cleared in the same update, so it works once.
 */
export async function acceptPortalInviteAction(token: string): Promise<ActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return fail("Your session has ended. Sign in again.");
    const invite = await findPortalInvite(token);
    if (!invite) return fail(PORTAL_INVITE_COPY.not_found.body);
    const problem = portalInviteProblem(invite, user.email, new Date());
    if (problem) return fail(PORTAL_INVITE_COPY[problem].body);

    const linked = await getDb().transaction(async (tx) => {
      const [row] = await tx
        .update(lps)
        .set({ userId: user.id, inviteTokenHash: null })
        .where(and(eq(lps.id, invite.lpId), eq(lps.inviteTokenHash, invite.tokenHash)))
        .returning({ id: lps.id });
      if (!row) return false;
      await recordAudit(
        { workspaceId: invite.workspaceId, actorType: "user", actorId: user.id, action: "lp.portal_join", targetType: "lp", targetId: row.id },
        tx,
      );
      return true;
    });
    if (!linked) return fail(PORTAL_INVITE_COPY.not_found.body);
  } catch (error) {
    return toActionError(error);
  }
  redirect("/lp");
}
