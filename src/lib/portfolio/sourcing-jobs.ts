import "server-only";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { subscriptions, theses, user, workspaceMembers, workspaces } from "@/db/schema";
import { getDirectoryData } from "@/lib/directory/investors";
import { canUse, computeAccess } from "@/lib/entitlements";
import { env } from "@/lib/env";
import { absoluteUrl } from "@/lib/http";
import { enqueueJob, type JobPayload, type JobRegistry } from "@/lib/jobs/queue";
import { hiddenListingIds, loadPublishedListings, loadThesis, sourcedDeals } from "./sourcing";
import { DIGEST_WINDOW_DAYS, isoWeekKey, selectDigestListings, sourcingDigestEmail } from "./sourcing-digest";
import { hasThesisCriteria } from "./thesis";

const SOURCING_DIGEST = "portfolio.sourcing_digest";
const DAY_MS = 86_400_000;

const digestPayload = z.object({ workspaceId: z.uuid() });

/** The subscription columns computeAccess reads. */
const subscriptionState = {
  plan: subscriptions.plan,
  status: subscriptions.status,
  seats: subscriptions.seats,
  trialPlan: subscriptions.trialPlan,
  trialEndsAt: subscriptions.trialEndsAt,
  trialUsedAt: subscriptions.trialUsedAt,
  readOnlyPlan: subscriptions.readOnlyPlan,
  readOnlyUntil: subscriptions.readOnlyUntil,
  cancelAtPeriodEnd: subscriptions.cancelAtPeriodEnd,
  currentPeriodEnd: subscriptions.currentPeriodEnd,
};

/**
 * Emails every member of an investor workspace the startups listed in the last seven days
 * that score 70 or more against its thesis. Nothing is sent when there are none, when the
 * digest is off, or when the plan no longer includes Portfolio.
 */
async function sendSourcingDigest(payload: JobPayload): Promise<void> {
  const { workspaceId } = digestPayload.parse(payload);
  const db = getDb();
  const [workspace] = await db
    .select({ name: workspaces.name, slug: workspaces.slug, kind: workspaces.kind, ...subscriptionState })
    .from(workspaces)
    .innerJoin(subscriptions, eq(subscriptions.workspaceId, workspaces.id))
    .where(eq(workspaces.id, workspaceId))
    .limit(1);
  if (!workspace || workspace.kind !== "investor" || !canUse(computeAccess(workspace), "portfolio")) return;

  const thesis = await loadThesis(workspaceId);
  if (!hasThesisCriteria(thesis) || !thesis.weeklyDigest) return;

  const now = new Date();
  const [published, hidden, inPipeline, directory] = await Promise.all([
    loadPublishedListings(new Date(now.getTime() - DIGEST_WINDOW_DAYS * DAY_MS)),
    hiddenListingIds(workspaceId),
    sourcedDeals(workspaceId),
    getDirectoryData(),
  ]);
  const matches = selectDigestListings(published, thesis, directory.countryRegion, {
    now,
    excludedWorkspaceIds: new Set([...hidden, ...inPipeline.keys()]),
  });
  if (matches.length === 0) return;

  const members = await db
    .select({ userId: user.id, email: user.email })
    .from(workspaceMembers)
    .innerJoin(user, eq(user.id, workspaceMembers.userId))
    .where(eq(workspaceMembers.workspaceId, workspaceId));
  const { subject, text } = sourcingDigestEmail({
    workspaceName: workspace.name,
    matches,
    sourcingUrl: absoluteUrl(`/w/${workspace.slug}/portfolio/sourcing`, env.APP_URL),
  });
  const week = isoWeekKey(now);
  for (const member of members) {
    await enqueueJob("email.send", { to: member.email, subject, text }, { dedupeKey: `${SOURCING_DIGEST}:${workspaceId}:${member.userId}:${week}` });
  }
}

export const sourcingJobHandlers: JobRegistry = {
  [SOURCING_DIGEST]: sendSourcingDigest,
};

/**
 * Queues this week's Sourcing digest for every investor workspace with full Portfolio access
 * and the weekly digest on. Run once a week; returns the number queued.
 */
export async function enqueueSourcingDigests(): Promise<number> {
  const rows = await getDb()
    .select({ workspaceId: workspaces.id, ...subscriptionState })
    .from(workspaces)
    .innerJoin(subscriptions, eq(subscriptions.workspaceId, workspaces.id))
    .innerJoin(theses, eq(theses.workspaceId, workspaces.id))
    .where(and(eq(workspaces.kind, "investor"), eq(theses.weeklyDigest, true)));
  const week = isoWeekKey(new Date());
  const eligible = rows.filter((row) => canUse(computeAccess(row), "portfolio"));
  for (const row of eligible) {
    await enqueueJob(SOURCING_DIGEST, { workspaceId: row.workspaceId }, { dedupeKey: `${SOURCING_DIGEST}:${row.workspaceId}:${week}` });
  }
  return eligible.length;
}
