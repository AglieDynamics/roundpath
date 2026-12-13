import "server-only";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { subscriptions, workspaces } from "@/db/schema";
import { computeAccess, type Access } from "@/lib/entitlements";

export type WorkspaceAccess = {
  workspace: typeof workspaces.$inferSelect;
  access: Access;
};

/** Plan access for a workspace without a signed-in member: public forms, API keys and jobs. */
export function accessFromSubscription(sub: typeof subscriptions.$inferSelect | null, now: Date = new Date()): Access {
  if (!sub) return computeAccess(null, now);
  return computeAccess(
    {
      plan: sub.plan,
      status: sub.status,
      seats: sub.seats,
      trialPlan: sub.trialPlan,
      trialEndsAt: sub.trialEndsAt,
      trialUsedAt: sub.trialUsedAt,
      readOnlyPlan: sub.readOnlyPlan,
      readOnlyUntil: sub.readOnlyUntil,
      cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
      currentPeriodEnd: sub.currentPeriodEnd,
    },
    now,
  );
}

export async function loadWorkspaceAccess(workspaceId: string): Promise<WorkspaceAccess | null> {
  const [row] = await getDb()
    .select({ workspace: workspaces, subscription: subscriptions })
    .from(workspaces)
    .leftJoin(subscriptions, eq(subscriptions.workspaceId, workspaces.id))
    .where(eq(workspaces.id, workspaceId))
    .limit(1);
  return row ? { workspace: row.workspace, access: accessFromSubscription(row.subscription) } : null;
}
