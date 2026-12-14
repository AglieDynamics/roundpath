import "server-only";
import { and, asc, count, eq, inArray, isNotNull, or, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { cookies } from "next/headers";
import { after } from "next/server";
import Stripe from "stripe";
import { getDb, type Db, type Tx } from "@/db";
import {
  accessRequests,
  demoRequests,
  evaluationOrders,
  files,
  session,
  staffMembers,
  subscriptions,
  user,
  workspaceInvites,
  workspaceMembers,
  workspaces,
} from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { getAuth } from "@/lib/auth";
import { getStripe } from "@/lib/billing/stripe";
import { LEGAL_ENTITY } from "@/lib/legal";
import type { CurrentUser } from "@/lib/session";
import { deleteObject } from "@/lib/storage";
import {
  accountBlockerMessage,
  OPEN_ORDER_STATES,
  planAccountDeletion,
  premiumInProgress,
  WORKSPACE_BLOCKER_MESSAGE,
  workspaceDeletionBlocker,
  type AccountDeletionPlan,
  type WorkspaceFacts,
} from "./deletion-rules";

/**
 * Deleting an account or a workspace (GDPR erasure). The order is fixed: check the rules,
 * end Stripe subscriptions (so nothing is billed for data that is gone), delete the rows in
 * one transaction that checks the rules again under lock, then delete the stored files once
 * the response is sent. If that second check fails, the subscriptions already ended stay
 * ended and the workspace carries on as after a downgrade. The audit entry keeps the actor as
 * an id only.
 */

const STRIPE_UNREACHABLE = "We couldn’t end the subscription with Stripe, so nothing was deleted. Try again in a moment.";
const PLAN_CHANGED = "Your workspaces changed while we were deleting. Check the list on this page and try again.";

/** Storage deletes run this many at a time. */
const STORAGE_DELETE_BATCH = 8;

// ---------- facts for the rules ----------

/** The rules' facts for each workspace the person belongs to, or for one of them. */
async function membershipFacts(conn: Db | Tx, userId: string, onlyWorkspaceId?: string): Promise<WorkspaceFacts[]> {
  const memberships = await conn
    .select({
      id: workspaces.id,
      name: workspaces.name,
      slug: workspaces.slug,
      sandboxOf: workspaces.sandboxOf,
      role: workspaceMembers.role,
    })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
    .where(and(eq(workspaceMembers.userId, userId), onlyWorkspaceId ? eq(workspaces.id, onlyWorkspaceId) : undefined))
    .orderBy(asc(workspaces.name));
  if (memberships.length === 0) return [];

  const ids = memberships.map((m) => m.id);
  const counts = await conn
    .select({
      workspaceId: workspaceMembers.workspaceId,
      members: count(),
      owners: sql<number>`count(*) filter (where ${workspaceMembers.role} = 'owner')`.mapWith(Number),
    })
    .from(workspaceMembers)
    .where(inArray(workspaceMembers.workspaceId, ids))
    .groupBy(workspaceMembers.workspaceId);
  const openOrders = await conn
    .select({
      workspaceId: evaluationOrders.workspaceId,
      tier: evaluationOrders.tier,
      state: evaluationOrders.state,
      paidAt: evaluationOrders.paidAt,
      priceCents: evaluationOrders.priceCents,
    })
    .from(evaluationOrders)
    .where(
      and(
        inArray(evaluationOrders.workspaceId, ids),
        eq(evaluationOrders.tier, "premium"),
        inArray(evaluationOrders.state, OPEN_ORDER_STATES),
      ),
    );

  const countsById = new Map(counts.map((c) => [c.workspaceId, c]));
  return memberships.map((m) => ({
    ...m,
    memberCount: countsById.get(m.id)?.members ?? 0,
    ownerCount: countsById.get(m.id)?.owners ?? 0,
    premiumInProgress: openOrders.filter((o) => o.workspaceId === m.id && premiumInProgress(o)).length,
  }));
}

async function isOnReviewerRoster(conn: Db | Tx, userId: string): Promise<boolean> {
  const [row] = await conn.select({ userId: staffMembers.userId }).from(staffMembers).where(eq(staffMembers.userId, userId)).limit(1);
  return row !== undefined;
}

async function planFor(conn: Db | Tx, userId: string): Promise<AccountDeletionPlan> {
  const isReviewer = await isOnReviewerRoster(conn, userId);
  return planAccountDeletion({ isReviewer, workspaces: await membershipFacts(conn, userId) });
}

/** What deleting this person's account would do, for the account page. */
export function accountDeletionPlan(userId: string): Promise<AccountDeletionPlan> {
  return planFor(getDb(), userId);
}

/** The rules' facts for one workspace the person belongs to, for its settings page. */
export async function workspaceDeletionFacts(userId: string, workspaceId: string): Promise<WorkspaceFacts | null> {
  const [facts] = await membershipFacts(getDb(), userId, workspaceId);
  return facts ?? null;
}

// ---------- Stripe ----------

/** Ends a subscription now. False when Stripe isn't connected or the subscription had already ended. */
async function cancelSubscriptionNow(stripe: Stripe, subscriptionId: string): Promise<boolean> {
  try {
    const current = await stripe.subscriptions.retrieve(subscriptionId);
    if (current.status === "canceled" || current.status === "incomplete_expired") return false;
    await stripe.subscriptions.cancel(subscriptionId);
    return true;
  } catch (error) {
    if (error instanceof Stripe.errors.StripeInvalidRequestError && error.code === "resource_missing") return false;
    throw error;
  }
}

/** Ends the Stripe subscriptions of these workspaces; returns how many were running. */
async function cancelSubscriptions(workspaceIds: readonly string[]): Promise<number> {
  const stripe = getStripe();
  if (!stripe || workspaceIds.length === 0) return 0;
  const rows = await getDb()
    .select({ subscriptionId: subscriptions.stripeSubscriptionId })
    .from(subscriptions)
    .where(and(inArray(subscriptions.workspaceId, workspaceIds), isNotNull(subscriptions.stripeSubscriptionId)));
  let cancelled = 0;
  for (const row of rows) {
    if (row.subscriptionId && (await cancelSubscriptionNow(stripe, row.subscriptionId))) cancelled += 1;
  }
  return cancelled;
}

/** Ends the subscriptions, or explains why nothing was deleted. */
async function endBilling(workspaceIds: readonly string[]): Promise<{ ok: true; cancelled: number } | { ok: false; error: string }> {
  try {
    return { ok: true, cancelled: await cancelSubscriptions(workspaceIds) };
  } catch (error) {
    console.error("Stripe subscription could not be cancelled before a deletion", error);
    return { ok: false, error: STRIPE_UNREACHABLE };
  }
}

// ---------- rows and files ----------

async function lockWorkspaces(tx: Tx, workspaceIds: readonly string[]): Promise<void> {
  if (workspaceIds.length === 0) return;
  await tx.select({ id: workspaces.id }).from(workspaces).where(inArray(workspaces.id, [...workspaceIds])).for("update");
}

/**
 * Deletes workspaces with their API sandboxes; the schema cascades to everything they hold.
 * Returns the storage keys of their files, to delete once the transaction has committed.
 */
async function deleteWorkspaceRows(tx: Tx, workspaceIds: readonly string[]): Promise<string[]> {
  if (workspaceIds.length === 0) return [];
  const ids = [...workspaceIds];
  const doomed = await tx
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(or(inArray(workspaces.id, ids), inArray(workspaces.sandboxOf, ids)));
  const doomedIds = doomed.map((w) => w.id);
  const stored = await tx.select({ key: files.storageKey }).from(files).where(inArray(files.workspaceId, doomedIds));
  await tx.delete(workspaces).where(inArray(workspaces.id, doomedIds));
  return stored.map((f) => f.key);
}

/**
 * Another member of the row's workspace (owners first, then the longest-standing), for
 * columns that must name a person and can't be emptied when the original one leaves.
 */
function successor(workspaceId: AnyPgColumn, leavingUserId: string): SQL {
  return sql`(
    select ${workspaceMembers.userId} from ${workspaceMembers}
    where ${workspaceMembers.workspaceId} = ${workspaceId} and ${workspaceMembers.userId} <> ${leavingUserId}
    order by (${workspaceMembers.role} = 'owner') desc, ${workspaceMembers.createdAt} asc
    limit 1
  )`;
}

/** Deletes stored objects after the response is sent. A failure is logged with the workspace prefix to clear by hand. */
function deleteStoredObjects(keys: readonly string[]): void {
  if (keys.length === 0) return;
  after(async () => {
    const failed: string[] = [];
    for (let i = 0; i < keys.length; i += STORAGE_DELETE_BATCH) {
      const batch = keys.slice(i, i + STORAGE_DELETE_BATCH);
      const results = await Promise.allSettled(batch.map((key) => deleteObject(key)));
      results.forEach((result, j) => {
        if (result.status === "rejected") failed.push(batch[j]!);
      });
    }
    if (failed.length > 0) {
      const prefixes = [...new Set(failed.map((key) => key.split("/").slice(0, 2).join("/")))];
      console.error(`Storage cleanup: ${failed.length} of ${keys.length} objects were not deleted. Clear these prefixes:`, prefixes);
    }
  });
}

// ---------- deletions ----------

/**
 * Deletes the person's account: the workspaces only they belong to, their place in shared
 * ones (where another member takes over as creator and inviter), their sessions, sign-in
 * methods, Shortlist, Match profile and early access or demo requests.
 */
export async function deleteAccount(person: CurrentUser): Promise<ActionResult> {
  const before = await planFor(getDb(), person.id);
  const blocker = before.blockers[0];
  if (blocker) return fail(accountBlockerMessage(blocker, LEGAL_ENTITY.privacyEmail));

  const removeIds = before.remove.map((w) => w.id);
  const billing = await endBilling(removeIds);
  if (!billing.ok) return fail(billing.error);

  const outcome = await getDb().transaction(async (tx) => {
    await lockWorkspaces(tx, [...before.remove, ...before.leave].map((w) => w.id));
    const current = await planFor(tx, person.id);
    if (current.blockers.length > 0 || current.remove.some((w) => !removeIds.includes(w.id))) return { ok: false as const };

    const storageKeys = await deleteWorkspaceRows(tx, current.remove.map((w) => w.id));
    await tx.update(workspaces).set({ createdBy: successor(workspaces.id, person.id) }).where(eq(workspaces.createdBy, person.id));
    await tx
      .update(workspaceInvites)
      .set({ invitedBy: successor(workspaceInvites.workspaceId, person.id) })
      .where(eq(workspaceInvites.invitedBy, person.id));
    await tx.delete(demoRequests).where(eq(demoRequests.userId, person.id));
    await tx.delete(accessRequests).where(sql`lower(${accessRequests.email}) = ${person.email.toLowerCase()}`);
    await tx.delete(session).where(eq(session.userId, person.id));
    await tx.delete(user).where(eq(user.id, person.id));
    await recordAudit(
      {
        actorType: "user",
        actorId: person.id,
        action: "account.delete",
        targetType: "user",
        targetId: person.id,
        meta: {
          workspacesDeleted: current.remove.length,
          workspacesLeft: current.leave.length,
          subscriptionsCancelled: billing.cancelled,
          files: storageKeys.length,
        },
      },
      tx,
    );
    return { ok: true as const, storageKeys };
  });
  if (!outcome.ok) return fail(PLAN_CHANGED);

  deleteStoredObjects(outcome.storageKeys);
  return ok(null);
}

/** Deletes one workspace for everyone in it. Owners only; see workspaceDeletionBlocker. */
export async function deleteWorkspace(actorId: string, workspaceId: string): Promise<ActionResult> {
  const facts = await workspaceDeletionFacts(actorId, workspaceId);
  if (!facts) return fail(WORKSPACE_BLOCKER_MESSAGE.not_owner);
  const blocker = workspaceDeletionBlocker(facts);
  if (blocker) return fail(WORKSPACE_BLOCKER_MESSAGE[blocker]);

  const billing = await endBilling([workspaceId]);
  if (!billing.ok) return fail(billing.error);

  const outcome = await getDb().transaction(async (tx) => {
    await lockWorkspaces(tx, [workspaceId]);
    const [current] = await membershipFacts(tx, actorId, workspaceId);
    if (!current) return { ok: false as const, error: WORKSPACE_BLOCKER_MESSAGE.not_owner };
    const again = workspaceDeletionBlocker(current);
    if (again) return { ok: false as const, error: WORKSPACE_BLOCKER_MESSAGE[again] };

    const storageKeys = await deleteWorkspaceRows(tx, [workspaceId]);
    await recordAudit(
      {
        actorType: "user",
        actorId,
        action: "workspace.delete",
        targetType: "workspace",
        targetId: workspaceId,
        meta: { members: current.memberCount, subscriptionsCancelled: billing.cancelled, files: storageKeys.length },
      },
      tx,
    );
    return { ok: true as const, storageKeys };
  });
  if (!outcome.ok) return fail(outcome.error);

  deleteStoredObjects(outcome.storageKeys);
  return ok(null);
}

/** Expires the sign-in cookies in this response, once the session rows are gone. */
export async function clearSessionCookies(): Promise<void> {
  const { authCookies } = await getAuth().$context;
  const jar = await cookies();
  for (const cookie of [authCookies.sessionToken, authCookies.sessionData, authCookies.dontRememberToken]) {
    jar.delete({ name: cookie.name, path: cookie.attributes.path, domain: cookie.attributes.domain, secure: cookie.attributes.secure });
  }
}
