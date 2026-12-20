import { describe, expect, it } from "vitest";
import {
  accountBlockerMessage,
  planAccountDeletion,
  premiumInProgress,
  workspaceDeletionBlocker,
  type WorkspaceFacts,
} from "./deletion-rules";

const PAID = new Date("2026-12-01T10:00:00Z");

function workspace(overrides: Partial<WorkspaceFacts> = {}): WorkspaceFacts {
  return {
    id: "w1",
    name: "Acme",
    slug: "acme",
    sandboxOf: null,
    role: "owner",
    memberCount: 1,
    ownerCount: 1,
    premiumInProgress: 0,
    ...overrides,
  };
}

describe("premium reviews in progress", () => {
  const order = { tier: "premium", state: "in_review", paidAt: PAID, priceCents: 250_000 } as const;

  it("counts a paid review until it is released, withdrawn or failed", () => {
    expect(premiumInProgress(order)).toBe(true);
    expect(premiumInProgress({ ...order, state: "ordered" })).toBe(true);
    expect(premiumInProgress({ ...order, state: "questions" })).toBe(true);
    for (const state of ["released", "shared", "withdrawn", "failed"] as const) {
      expect(premiumInProgress({ ...order, state })).toBe(false);
    }
  });

  it("ignores an order still waiting for payment, and other tiers", () => {
    expect(premiumInProgress({ ...order, state: "ordered", paidAt: null })).toBe(false);
    expect(premiumInProgress({ ...order, tier: "pro" })).toBe(false);
  });

  it("counts a free re-review, which never waits for payment", () => {
    expect(premiumInProgress({ ...order, state: "ordered", paidAt: null, priceCents: 0 })).toBe(true);
  });
});

describe("account deletion", () => {
  it("deletes workspaces only the person belongs to and leaves shared ones", () => {
    const plan = planAccountDeletion({
      isReviewer: false,
      workspaces: [
        workspace({ id: "solo", name: "Solo", slug: "solo" }),
        workspace({ id: "team", name: "Team", slug: "team", role: "member", memberCount: 3, ownerCount: 1 }),
        workspace({ id: "shared", name: "Shared", slug: "shared", memberCount: 2, ownerCount: 2 }),
      ],
    });
    expect(plan.remove.map((w) => w.id)).toEqual(["solo"]);
    expect(plan.leave.map((w) => w.id)).toEqual(["team", "shared"]);
    expect(plan.blockers).toEqual([]);
  });

  it("refuses while the person is the only owner of a workspace others use", () => {
    const plan = planAccountDeletion({
      isReviewer: false,
      workspaces: [workspace({ memberCount: 2, ownerCount: 1 })],
    });
    expect(plan.blockers).toEqual([{ reason: "only_owner", workspace: { id: "w1", name: "Acme", slug: "acme" } }]);
  });

  it("leaves API sandboxes out: each goes with the workspace it belongs to", () => {
    const plan = planAccountDeletion({
      isReviewer: false,
      workspaces: [
        workspace({ id: "parent", name: "Fund", slug: "fund", memberCount: 2, ownerCount: 2 }),
        workspace({ id: "sole-sandbox", sandboxOf: "parent", memberCount: 1, ownerCount: 1 }),
        workspace({ id: "shared-sandbox", sandboxOf: "parent", memberCount: 2, ownerCount: 1 }),
      ],
    });
    expect(plan.remove).toEqual([]);
    expect(plan.leave.map((w) => w.id)).toEqual(["parent"]);
    expect(plan.blockers).toEqual([]);
  });

  it("refuses while a workspace it would delete has a Premium review under way", () => {
    const plan = planAccountDeletion({ isReviewer: false, workspaces: [workspace({ premiumInProgress: 1 })] });
    expect(plan.blockers.map((b) => b.reason)).toEqual(["premium_in_progress"]);
  });

  it("ignores Premium reviews in workspaces the person only leaves", () => {
    const plan = planAccountDeletion({
      isReviewer: false,
      workspaces: [workspace({ memberCount: 2, ownerCount: 2, premiumInProgress: 1 })],
    });
    expect(plan.blockers).toEqual([]);
  });

  it("refuses for people on the reviewer roster", () => {
    const plan = planAccountDeletion({ isReviewer: true, workspaces: [] });
    expect(plan.blockers).toEqual([{ reason: "reviewer" }]);
  });

  it("explains each blocker in words the person can act on", () => {
    const acme = { id: "w1", name: "Acme", slug: "acme" };
    expect(accountBlockerMessage({ reason: "reviewer" }, "privacy@roundpath.tech")).toContain("privacy@roundpath.tech");
    expect(accountBlockerMessage({ reason: "only_owner", workspace: acme }, "x")).toContain("only owner of Acme");
    expect(accountBlockerMessage({ reason: "premium_in_progress", workspace: acme }, "x")).toContain("Withdraw it");
  });
});

describe("workspace deletion", () => {
  it("is for owners only", () => {
    expect(workspaceDeletionBlocker(workspace())).toBeNull();
    expect(workspaceDeletionBlocker(workspace({ role: "member" }))).toBe("not_owner");
    expect(workspaceDeletionBlocker(workspace({ role: "viewer" }))).toBe("not_owner");
  });

  it("sends sandboxes to the API settings of their workspace", () => {
    expect(workspaceDeletionBlocker(workspace({ sandboxOf: "parent" }))).toBe("sandbox");
  });

  it("waits for Premium reviews under way", () => {
    expect(workspaceDeletionBlocker(workspace({ premiumInProgress: 2 }))).toBe("premium_in_progress");
  });

  it("does not depend on other members", () => {
    expect(workspaceDeletionBlocker(workspace({ memberCount: 5, ownerCount: 2 }))).toBeNull();
  });
});
