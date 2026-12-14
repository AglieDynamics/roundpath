import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "@/db";
import { staffMembers, subscriptions, workspaceMembers, workspaces } from "@/db/schema";
import { getAuth } from "@/lib/auth";
import {
  canUse,
  computeAccess,
  type Access,
  type Feature,
  type SubscriptionState,
  type WorkspaceKind,
} from "@/lib/entitlements";

/**
 * Data access layer for identity and authorization. Every page and server action resolves
 * the user, workspace, role and plan through here; nothing else reads the session.
 */

export type CurrentUser = {
  id: string;
  name: string;
  email: string;
  twoFactorEnabled: boolean;
  /** When the current session began, for actions that need a recent sign-in. */
  signedInAt: Date;
};
export type MemberRole = "owner" | "member" | "viewer";
export type WorkspaceSummary = { id: string; name: string; slug: string; kind: WorkspaceKind };
export type WorkspaceContext = {
  user: CurrentUser;
  workspace: WorkspaceSummary;
  role: MemberRole;
  access: Access;
};

const ROLE_RANK: Record<MemberRole, number> = { viewer: 0, member: 1, owner: 2 };

/** Raised by authorize* helpers; the message is safe to show to the user. */
export class AuthorizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthorizationError";
  }
}

export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  // Read the request first: it marks the caller as dynamic before anything touches config.
  const requestHeaders = await headers();
  const result = await getAuth().api.getSession({ headers: requestHeaders });
  if (!result) return null;
  const u = result.user;
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    twoFactorEnabled: Boolean(u.twoFactorEnabled),
    signedInAt: new Date(result.session.createdAt),
  };
});

/** For pages: the signed-in user, or a redirect to sign-in that returns to `next`. */
export async function requireUser(next: string): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(next)}`);
  return user;
}

export const listWorkspaces = cache(async (userId: string): Promise<(WorkspaceSummary & { role: MemberRole })[]> => {
  return getDb()
    .select({
      id: workspaces.id,
      name: workspaces.name,
      slug: workspaces.slug,
      kind: workspaces.kind,
      role: workspaceMembers.role,
    })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
    .where(eq(workspaceMembers.userId, userId))
    .orderBy(asc(workspaces.name));
});

const loadWorkspace = cache(async (slug: string, userId: string) => {
  const [row] = await getDb()
    .select({ workspace: workspaces, role: workspaceMembers.role, subscription: subscriptions })
    .from(workspaces)
    .innerJoin(
      workspaceMembers,
      and(eq(workspaceMembers.workspaceId, workspaces.id), eq(workspaceMembers.userId, userId)),
    )
    .leftJoin(subscriptions, eq(subscriptions.workspaceId, workspaces.id))
    .where(eq(workspaces.slug, slug))
    .limit(1);
  return row ?? null;
});

function toSubscriptionState(s: typeof subscriptions.$inferSelect | null): SubscriptionState | null {
  if (!s) return null;
  return {
    plan: s.plan,
    status: s.status,
    seats: s.seats,
    trialPlan: s.trialPlan,
    trialEndsAt: s.trialEndsAt,
    trialUsedAt: s.trialUsedAt,
    readOnlyPlan: s.readOnlyPlan,
    readOnlyUntil: s.readOnlyUntil,
    cancelAtPeriodEnd: s.cancelAtPeriodEnd,
    currentPeriodEnd: s.currentPeriodEnd,
  };
}

async function resolveWorkspace(slug: string, user: CurrentUser): Promise<WorkspaceContext | null> {
  const row = await loadWorkspace(slug, user.id);
  if (!row) return null;
  const w = row.workspace;
  return {
    user,
    workspace: { id: w.id, name: w.name, slug: w.slug, kind: w.kind },
    role: row.role,
    access: computeAccess(toSubscriptionState(row.subscription)),
  };
}

/** For pages: the workspace the user belongs to, or sign-in / not found. */
export async function requireWorkspace(slug: string): Promise<WorkspaceContext> {
  const user = await requireUser(`/w/${slug}`);
  const ctx = await resolveWorkspace(slug, user);
  if (!ctx) notFound();
  return ctx;
}

export type AuthorizeOptions = {
  /** Minimum role. Defaults to member, since actions change data. */
  role?: MemberRole;
  /** Paid feature the action needs, with write access. */
  feature?: Feature;
};

/** For server actions and route handlers: throws AuthorizationError instead of redirecting. */
export async function authorizeWorkspace(slug: string, opts: AuthorizeOptions = {}): Promise<WorkspaceContext> {
  const user = await getCurrentUser();
  if (!user) throw new AuthorizationError("Your session has ended. Sign in again.");
  const ctx = await resolveWorkspace(slug, user);
  if (!ctx) throw new AuthorizationError("You don’t have access to this workspace.");
  const role = opts.role ?? "member";
  if (ROLE_RANK[ctx.role] < ROLE_RANK[role]) {
    throw new AuthorizationError(
      role === "owner" ? "Only the workspace owner can do this." : "Viewers can’t make changes. Ask the owner for member access.",
    );
  }
  if (opts.feature && !canUse(ctx.access, opts.feature)) {
    throw new AuthorizationError(
      ctx.access.mode === "read_only"
        ? "This workspace is read-only after the plan ended. Choose a plan to make changes."
        : "This needs a paid plan. Start a trial or choose a plan in Billing.",
    );
  }
  return ctx;
}

export function hasRole(ctx: WorkspaceContext, role: MemberRole): boolean {
  return ROLE_RANK[ctx.role] >= ROLE_RANK[role];
}

export const getStaffRole = cache(async (userId: string) => {
  const [row] = await getDb()
    .select()
    .from(staffMembers)
    .where(and(eq(staffMembers.userId, userId), eq(staffMembers.active, true)))
    .limit(1);
  return row ?? null;
});
