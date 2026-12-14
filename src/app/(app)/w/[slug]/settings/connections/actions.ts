"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { fail, ok, toActionError, type ActionResult } from "@/lib/action-result";
import { clientIp } from "@/lib/http";
import { disconnectMailbox, rescanMailbox } from "@/lib/integrations/mail/connections";
import type { RevokeResult } from "@/lib/integrations/mail/notices";
import type { MailProvider } from "@/lib/integrations/mail/providers";
import { authorizeWorkspace } from "@/lib/session";

/**
 * Disconnects the person's own mailbox: revokes the grant where the provider allows it and
 * deletes the stored tokens. Any member may do this, on any plan, so access can always be withdrawn.
 */
export async function disconnectMailboxAction(slug: string): Promise<ActionResult<{ provider: MailProvider; revoke: RevokeResult }>> {
  try {
    const ctx = await authorizeWorkspace(slug, { role: "viewer" });
    const h = await headers();
    const result = await disconnectMailbox(ctx.workspace.id, ctx.user.id, {
      actorType: "user",
      actorId: ctx.user.id,
      ip: clientIp(h),
      userAgent: h.get("user-agent"),
    });
    if (!result) return fail("This mailbox is already disconnected. Refresh the page.");
    refresh();
    return ok(result);
  } catch (error) {
    return toActionError(error);
  }
}

/** Reads the last 90 days of the person's mailbox again, e.g. after adding investors' emails. */
export async function rescanMailboxAction(slug: string): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, { feature: "raise_crm" });
    if (!(await rescanMailbox(ctx.workspace.id, ctx.user.id))) return fail("Reconnect your mailbox before scanning again.");
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}
