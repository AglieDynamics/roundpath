import "server-only";
import { cache } from "react";
import { canUse, computeAccess, type Limits } from "@/lib/entitlements";
import { authorizeWorkspace, getCurrentUser, hasRole, listWorkspaces, type CurrentUser } from "@/lib/session";
import type { PipelineWorkspace } from "./types";

/** Limits for visitors who are signed out or have no workspace. */
export const FREE_LIMITS: Limits = computeAccess(null).limits;

/** The signed-in person on the public investor tools. */
export type Viewer = {
  user: CurrentUser;
  /** The most generous limits across the person's workspaces. */
  limits: Limits;
  /** Founder workspaces where the person is a member or owner. */
  pipelineWorkspaces: PipelineWorkspace[];
};

function mostGenerous(a: Limits, b: Limits): Limits {
  return {
    matchResults: Math.max(a.matchResults, b.matchResults),
    shortlist: Math.max(a.shortlist, b.shortlist),
    sourcingResults: Math.max(a.sourcingResults, b.sourcingResults),
    positions: Math.max(a.positions, b.positions),
    dataRoomBytes: Math.max(a.dataRoomBytes, b.dataRoomBytes),
  };
}

/** The signed-in person with their limits and pipeline workspaces, or null when signed out. */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const user = await getCurrentUser();
  if (!user) return null;
  const memberships = await listWorkspaces(user.id);
  const contexts = await Promise.all(memberships.map((w) => authorizeWorkspace(w.slug, { role: "viewer" })));
  return {
    user,
    limits: contexts.reduce((limits, ctx) => mostGenerous(limits, ctx.access.limits), FREE_LIMITS),
    pipelineWorkspaces: contexts
      .filter((ctx) => ctx.workspace.kind === "founder" && hasRole(ctx, "member"))
      .map((ctx) => ({
        slug: ctx.workspace.slug,
        name: ctx.workspace.name,
        hasRaiseCrm: canUse(ctx.access, "raise_crm"),
      })),
  };
});
