import "server-only";
import { eq, isNull } from "drizzle-orm";
import type Stripe from "stripe";
import { z } from "zod";
import { getDb } from "@/db";
import { subscriptions, workspaces } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { stripePriceIds } from "./stripe";
import { planSubscriptionSync, snapshotFromStripe } from "./subscription-sync";

export type SubscriptionRow = typeof subscriptions.$inferSelect;

/** The workspace's subscription row. Every workspace gets one when it is created. */
export async function getSubscriptionRow(workspaceId: string): Promise<SubscriptionRow | null> {
  const [row] = await getDb().select().from(subscriptions).where(eq(subscriptions.workspaceId, workspaceId)).limit(1);
  return row ?? null;
}

/** The workspace's Stripe customer, created on its first checkout and reused after that. */
export async function ensureStripeCustomer(
  stripe: Stripe,
  workspace: { id: string; name: string },
  email: string,
): Promise<string> {
  const existing = await getSubscriptionRow(workspace.id);
  if (existing?.stripeCustomerId) return existing.stripeCustomerId;

  const customer = await stripe.customers.create({ email, name: workspace.name, metadata: { workspaceId: workspace.id } });
  const [saved] = await getDb()
    .insert(subscriptions)
    .values({ workspaceId: workspace.id, stripeCustomerId: customer.id })
    .onConflictDoUpdate({
      target: subscriptions.workspaceId,
      set: { stripeCustomerId: customer.id },
      setWhere: isNull(subscriptions.stripeCustomerId),
    })
    .returning({ stripeCustomerId: subscriptions.stripeCustomerId });
  if (saved?.stripeCustomerId) return saved.stripeCustomerId;

  // A concurrent checkout saved its customer first: use that one and drop ours.
  await stripe.customers.del(customer.id);
  const current = await getSubscriptionRow(workspace.id);
  if (!current?.stripeCustomerId) throw new Error(`No Stripe customer saved for workspace ${workspace.id}`);
  return current.stripeCustomerId;
}

const workspaceIdSchema = z.uuid();

/** Finds the workspace a subscription belongs to: our metadata first, then stored Stripe ids. */
async function resolveWorkspaceId(
  candidates: readonly (string | null | undefined)[],
  subscriptionId: string,
  customerId: string,
): Promise<string | null> {
  const db = getDb();
  for (const candidate of candidates) {
    const parsed = workspaceIdSchema.safeParse(candidate);
    if (!parsed.success) continue;
    const [ws] = await db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, parsed.data)).limit(1);
    if (ws) return ws.id;
  }
  for (const match of [eq(subscriptions.stripeSubscriptionId, subscriptionId), eq(subscriptions.stripeCustomerId, customerId)]) {
    const [row] = await db.select({ workspaceId: subscriptions.workspaceId }).from(subscriptions).where(match).limit(1);
    if (row) return row.workspaceId;
  }
  return null;
}

export type SyncResult = "applied" | "unchanged" | "unknown_price" | "unknown_workspace";

export type SyncSource = {
  /** Workspace id we attached to the checkout (client_reference_id), when known. */
  workspaceId?: string | null;
  eventId?: string;
  eventType?: string;
  /** Set when a signed-in user's action caused the change; otherwise Stripe did. */
  actorId?: string;
};

/**
 * Writes a Stripe subscription's current state to the workspace's subscription row and
 * audits the change. Safe to call repeatedly with the same subscription.
 */
export async function applyStripeSubscription(sub: Stripe.Subscription, source: SyncSource): Promise<SyncResult> {
  const snap = snapshotFromStripe(sub, stripePriceIds());
  if (!snap) return "unknown_price";
  const workspaceId = await resolveWorkspaceId(
    [source.workspaceId, sub.metadata.workspaceId],
    snap.subscriptionId,
    snap.customerId,
  );
  if (!workspaceId) return "unknown_workspace";

  return getDb().transaction(async (tx) => {
    await tx.insert(subscriptions).values({ workspaceId }).onConflictDoNothing();
    const [row] = await tx
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.workspaceId, workspaceId))
      .for("update");
    if (!row) throw new Error(`Subscription row missing for workspace ${workspaceId}`);

    const plan = planSubscriptionSync(row, snap, new Date());
    if (Object.keys(plan.changes).length === 0) return "unchanged";
    await tx.update(subscriptions).set(plan.changes).where(eq(subscriptions.workspaceId, workspaceId));
    if (plan.action) {
      await recordAudit(
        {
          workspaceId,
          actorType: source.actorId ? "user" : "system",
          actorId: source.actorId,
          action: plan.action,
          targetType: "stripe_subscription",
          targetId: snap.subscriptionId,
          meta: {
            plan: snap.plan,
            interval: snap.interval,
            seats: snap.seats,
            stripeStatus: sub.status,
            changed: Object.keys(plan.changes),
            eventId: source.eventId,
            eventType: source.eventType,
          },
        },
        tx,
      );
    }
    return "applied";
  });
}
