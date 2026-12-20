import "server-only";
import { and, asc, count, desc, eq, inArray, ne } from "drizzle-orm";
import { getDb } from "@/db";
import { evaluationOrders, reviewGates, staffMembers, user } from "@/db/schema";
import { IN_REVIEW_STATES } from "./console";
import type { StaffRole } from "./rules";

/** The named reviewer roster. Members are deactivated, never deleted, so gates keep their signer. */

export type RosterMember = {
  userId: string;
  name: string;
  email: string;
  role: StaffRole;
  isLead: boolean;
  freelance: boolean;
  active: boolean;
  createdAt: Date;
  /** Unsigned gates they hold on orders still in review. */
  openGates: number;
};

/** Everyone on the roster, active first, then by role and name. */
export async function listRoster(): Promise<RosterMember[]> {
  const db = getDb();
  const held = db
    .select({ assigneeId: reviewGates.assigneeId, n: count().as("n") })
    .from(reviewGates)
    .innerJoin(evaluationOrders, eq(evaluationOrders.id, reviewGates.orderId))
    .where(and(ne(reviewGates.status, "signed"), eq(evaluationOrders.tier, "premium"), inArray(evaluationOrders.state, [...IN_REVIEW_STATES])))
    .groupBy(reviewGates.assigneeId)
    .as("held");
  const rows = await db
    .select({
      userId: staffMembers.userId,
      name: user.name,
      email: user.email,
      role: staffMembers.role,
      isLead: staffMembers.isLead,
      freelance: staffMembers.freelance,
      active: staffMembers.active,
      createdAt: staffMembers.createdAt,
      openGates: held.n,
    })
    .from(staffMembers)
    .innerJoin(user, eq(user.id, staffMembers.userId))
    .leftJoin(held, eq(held.assigneeId, staffMembers.userId))
    .orderBy(desc(staffMembers.active), asc(staffMembers.role), asc(user.name));
  return rows.map((r) => ({ ...r, openGates: r.openGates ?? 0 }));
}

export type Reviewer = { userId: string; name: string; role: StaffRole };

/** Active reviewers, for assigning gates and second reads. */
export async function activeReviewers(): Promise<Reviewer[]> {
  return getDb()
    .select({ userId: staffMembers.userId, name: user.name, role: staffMembers.role })
    .from(staffMembers)
    .innerJoin(user, eq(user.id, staffMembers.userId))
    .where(eq(staffMembers.active, true))
    .orderBy(asc(user.name));
}

/** One roster member's rule-relevant fields, or null when they aren't on the roster. */
export async function rosterEntry(userId: string): Promise<{ userId: string; role: StaffRole; active: boolean } | null> {
  const [row] = await getDb()
    .select({ userId: staffMembers.userId, role: staffMembers.role, active: staffMembers.active })
    .from(staffMembers)
    .where(eq(staffMembers.userId, userId))
    .limit(1);
  return row ?? null;
}
