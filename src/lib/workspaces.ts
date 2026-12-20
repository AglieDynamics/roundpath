import "server-only";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { companies, rounds, subscriptions, workspaceMembers, workspaces } from "@/db/schema";
import { randomToken } from "@/lib/crypto";
import { computeAccess, TRIAL_PLAN_FOR_KIND, type SubscriptionState, type WorkspaceKind } from "@/lib/entitlements";
import { TRIAL_DAYS } from "@/lib/plans";
import { COMPANY_STAGE_LABEL, type CompanyStage } from "@/lib/taxonomy";
import { recordAudit } from "@/lib/audit";
import { slugify } from "@/lib/slug";

async function uniqueSlug(name: string): Promise<string> {
  const base = slugify(name);
  const db = getDb();
  for (let i = 0; i < 5; i++) {
    const candidate = i === 0 ? base : `${base}-${randomToken(3).toLowerCase().replace(/[^a-z0-9]/g, "")}`;
    const [taken] = await db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.slug, candidate)).limit(1);
    if (!taken) return candidate;
  }
  return `${base}-${crypto.randomUUID().slice(0, 8)}`;
}

export type NewFounderWorkspace = {
  kind: "founder";
  name: string;
  stage: CompanyStage;
  currency: string;
  roundTarget: number | null;
  website: string | null;
};
export type NewInvestorWorkspace = { kind: "investor"; name: string };

/** Creates a workspace with its owner, a free subscription and, for founders, company and round. */
export async function createWorkspace(
  userId: string,
  input: NewFounderWorkspace | NewInvestorWorkspace,
): Promise<{ slug: string }> {
  const slug = await uniqueSlug(input.name);
  await getDb().transaction(async (tx) => {
    const [ws] = await tx
      .insert(workspaces)
      .values({ name: input.name, slug, kind: input.kind, createdBy: userId })
      .returning({ id: workspaces.id });
    const workspaceId = ws!.id;
    await tx.insert(workspaceMembers).values({ workspaceId, userId, role: "owner" });
    await tx.insert(subscriptions).values({ workspaceId });
    if (input.kind === "founder") {
      const domain = input.website ? new URL(input.website).hostname.replace(/^www\./, "") : null;
      await tx.insert(companies).values({
        workspaceId,
        name: input.name,
        website: input.website,
        domain,
        stage: input.stage,
      });
      await tx.insert(rounds).values({
        workspaceId,
        name: `${COMPANY_STAGE_LABEL[input.stage]} round`,
        stage: input.stage,
        currency: input.currency,
        targetAmount: input.roundTarget,
      });
    }
    await recordAudit(
      { workspaceId, actorType: "user", actorId: userId, action: "workspace.create", targetType: "workspace", targetId: workspaceId },
      tx,
    );
  });
  return { slug };
}

/**
 * Starts the one no-card trial a workspace gets (Founder Pro or Investor Pro).
 * Returns the trial end, or an error message safe to show.
 */
export async function startTrial(
  workspaceId: string,
  kind: WorkspaceKind,
  userId: string,
): Promise<{ ok: true; endsAt: Date } | { ok: false; error: string }> {
  const db = getDb();
  const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.workspaceId, workspaceId)).limit(1);
  const state: SubscriptionState | null = sub
    ? {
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
      }
    : null;
  if (!computeAccess(state).canStartTrial) {
    return { ok: false, error: "This workspace has already used its free trial." };
  }
  const now = new Date();
  const endsAt = new Date(now.getTime() + TRIAL_DAYS * 86_400_000);
  const trialPlan = TRIAL_PLAN_FOR_KIND[kind];
  await db
    .insert(subscriptions)
    .values({ workspaceId, status: "trialing", trialPlan, trialEndsAt: endsAt, trialUsedAt: now })
    .onConflictDoUpdate({
      target: subscriptions.workspaceId,
      set: { status: "trialing", trialPlan, trialEndsAt: endsAt, trialUsedAt: now, readOnlyPlan: null, readOnlyUntil: null },
    });
  await recordAudit({
    workspaceId,
    actorType: "user",
    actorId: userId,
    action: "billing.trial_start",
    meta: { plan: trialPlan, endsAt: endsAt.toISOString() },
  });
  return { ok: true, endsAt };
}
