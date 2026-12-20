/**
 * Who may delete what: an account (with the workspaces only that person belongs to) or one
 * workspace. Pure, so the account page, the settings page and their actions share one set of
 * rules, covered by unit tests.
 */
import { awaitingPayment } from "@/lib/evaluate/premium";
import type { Role } from "@/lib/members/rules";
import type { OrderState } from "@/lib/review/rules";

/** Order states after which a Premium review no longer needs its workspace. */
const SETTLED_STATES: ReadonlySet<OrderState> = new Set(["released", "shared", "withdrawn", "failed"]);

/** States a Premium order can still be in while its review is under way. */
export const OPEN_ORDER_STATES = ["ordered", "ai_draft", "in_review", "questions"] as const satisfies readonly OrderState[];

export type PremiumOrderFacts = { tier: string; state: OrderState; paidAt: Date | null; priceCents: number };

/**
 * A Premium review under way: paid (or a free re-review) and not yet released, withdrawn or
 * failed. Deleting its workspace would end the review without the refund a withdrawal gives.
 */
export function premiumInProgress(order: PremiumOrderFacts): boolean {
  return order.tier === "premium" && !SETTLED_STATES.has(order.state) && !awaitingPayment(order);
}

/** What the rules need to know about one workspace and the person's place in it. */
export type WorkspaceFacts = {
  id: string;
  name: string;
  slug: string;
  /** Set when the workspace is the API sandbox of another workspace. */
  sandboxOf: string | null;
  role: Role;
  memberCount: number;
  ownerCount: number;
  premiumInProgress: number;
};

export type WorkspaceRef = Pick<WorkspaceFacts, "id" | "name" | "slug">;

const ref = ({ id, name, slug }: WorkspaceFacts): WorkspaceRef => ({ id, name, slug });

// ---------- account ----------

export type AccountBlocker =
  /** On RoundPath's reviewer roster: signed reviews keep their signer, so staff close accounts by email. */
  | { reason: "reviewer" }
  /** The only owner of a workspace other people still use. */
  | { reason: "only_owner"; workspace: WorkspaceRef }
  /** A workspace that would be deleted has a Premium review under way. */
  | { reason: "premium_in_progress"; workspace: WorkspaceRef };

export type AccountDeletionPlan = {
  /** Workspaces only this person belongs to: deleted with the account. */
  remove: WorkspaceRef[];
  /** Shared workspaces the person leaves; the other members keep them. */
  leave: WorkspaceRef[];
  blockers: AccountBlocker[];
};

/**
 * What deleting an account does. Workspaces with no other member go with it; shared ones are
 * left, which needs another owner there. API sandboxes are left out: a sandbox is deleted with
 * the workspace it belongs to, whose owners manage it, and its members are a copy taken when it
 * was made, so being its only member says nothing about who still uses it.
 */
export function planAccountDeletion(input: { isReviewer: boolean; workspaces: readonly WorkspaceFacts[] }): AccountDeletionPlan {
  const plan: AccountDeletionPlan = { remove: [], leave: [], blockers: input.isReviewer ? [{ reason: "reviewer" }] : [] };
  for (const workspace of input.workspaces) {
    if (workspace.sandboxOf !== null) continue;
    if (workspace.memberCount <= 1) {
      plan.remove.push(ref(workspace));
      if (workspace.premiumInProgress > 0) plan.blockers.push({ reason: "premium_in_progress", workspace: ref(workspace) });
      continue;
    }
    plan.leave.push(ref(workspace));
    if (workspace.role === "owner" && workspace.ownerCount <= 1) {
      plan.blockers.push({ reason: "only_owner", workspace: ref(workspace) });
    }
  }
  return plan;
}

/** What to tell the person about one blocker, with the privacy address for reviewers. */
export function accountBlockerMessage(blocker: AccountBlocker, privacyEmail: string): string {
  switch (blocker.reason) {
    case "reviewer":
      return `You’re on RoundPath’s reviewer roster, and the reviews you signed keep your name for 7 years. Email ${privacyEmail} and we’ll close your account.`;
    case "only_owner":
      return `You’re the only owner of ${blocker.workspace.name}, and other people use it. Make someone else an owner, or remove the other members, then try again.`;
    case "premium_in_progress":
      return `${blocker.workspace.name} has a Premium review under way. Withdraw it, or wait until it’s released, then try again.`;
  }
}

// ---------- one workspace ----------

export type WorkspaceBlocker = "not_owner" | "sandbox" | "premium_in_progress";

/** Why this person can't delete the workspace, or null when they can. */
export function workspaceDeletionBlocker(workspace: WorkspaceFacts): WorkspaceBlocker | null {
  if (workspace.role !== "owner") return "not_owner";
  if (workspace.sandboxOf !== null) return "sandbox";
  if (workspace.premiumInProgress > 0) return "premium_in_progress";
  return null;
}

export const WORKSPACE_BLOCKER_MESSAGE: Record<WorkspaceBlocker, string> = {
  not_owner: "Only an owner can delete the workspace.",
  sandbox: "This is an API sandbox. Delete it from Settings, API in the workspace it belongs to.",
  premium_in_progress: "A Premium review is under way. Withdraw it, or wait until it’s released, before you delete the workspace.",
};
