"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { fail, ok, toActionError, type ActionResult } from "@/lib/action-result";
import { canUse } from "@/lib/entitlements";
import { clientIp } from "@/lib/http";
import { disconnectMailbox, rescanMailbox, saveMatchAddresses } from "@/lib/integrations/mail/connections";
import type { RevokeResult } from "@/lib/integrations/mail/notices";
import type { MailProvider } from "@/lib/integrations/mail/providers";
import { authorizeWorkspace, hasRole, type WorkspaceContext } from "@/lib/session";

async function auditContext(ctx: WorkspaceContext) {
  const h = await headers();
  return { actorType: "user" as const, actorId: ctx.user.id, ip: clientIp(h), userAgent: h.get("user-agent") };
}

/**
 * Disconnects the person's own mailbox: revokes the grant where the provider allows it and
 * deletes the stored tokens. Any member may do this, on any plan, so access can always be withdrawn.
 */
export async function disconnectMailboxAction(slug: string): Promise<ActionResult<{ provider: MailProvider; revoke: RevokeResult }>> {
  try {
    const ctx = await authorizeWorkspace(slug, { role: "viewer" });
    const result = await disconnectMailbox(ctx.workspace.id, ctx.user.id, await auditContext(ctx));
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

const matchAddressesSchema = z.object({
  addresses: z.array(z.string().trim().max(320)).max(5000),
});

/**
 * Saves which investor addresses on the board the person's own mailbox logs mail with.
 * Newly ticked ones are read again from 90 days back. Unticking is allowed on any plan and
 * role, so the person can always narrow what is read; ticking needs member access and Raise.
 */
export async function saveMatchAddressesAction(
  slug: string,
  input: z.input<typeof matchAddressesSchema>,
): Promise<ActionResult<{ added: number; removed: number; rescan: boolean }>> {
  try {
    const ctx = await authorizeWorkspace(slug, { role: "viewer" });
    const parsed = matchAddressesSchema.safeParse(input);
    if (!parsed.success) return fail("Your choices didn’t come through. Refresh the page and try again.");
    const result = await saveMatchAddresses({
      workspaceId: ctx.workspace.id,
      userId: ctx.user.id,
      chosen: parsed.data.addresses,
      mayAdd: hasRole(ctx, "member") && canUse(ctx.access, "raise_crm"),
      audit: await auditContext(ctx),
    });
    if (!result.ok) {
      return fail(
        result.reason === "no_mailbox"
          ? "Your mailbox isn’t connected any more. Refresh the page."
          : "Logging more investors needs member access and a plan with Raise. You can still untick addresses.",
      );
    }
    refresh();
    return ok({ added: result.added, removed: result.removed, rescan: result.rescan });
  } catch (error) {
    return toActionError(error);
  }
}
