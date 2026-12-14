import "server-only";
import { and, eq, exists, inArray, or, sql, type SQL } from "drizzle-orm";
import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { evaluationOrders, qualitySamples, reviewGates } from "@/db/schema";
import { fail, toActionError } from "@/lib/action-result";
import { AuthorizationError, getCurrentUser, getStaffRole, requireUser, type CurrentUser } from "@/lib/session";
import { CONSOLE_STATES } from "./console";
import type { StaffRole } from "./rules";

/**
 * Who may use the reviewer console and which orders they reach. Only active members of
 * RoundPath's reviewer roster get in; everyone else sees a generic not-found. Leads and
 * employed reviewers see every Premium order in review, released or withdrawn (read-only);
 * freelance reviewers see only the orders where they hold or signed a gate, or are the
 * quality second reader.
 */

export type StaffContext = { user: CurrentUser; role: StaffRole; isLead: boolean; freelance: boolean };

/** Raised when a review rule refuses an action; the message is safe to show. */
export class ReviewRejected extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReviewRejected";
  }
}

/** For console actions: a refused review rule becomes its message, anything else goes to toActionError. */
export function toReviewActionError(error: unknown): { ok: false; error: string } {
  return error instanceof ReviewRejected ? fail(error.message) : toActionError(error);
}

async function staffFor(user: CurrentUser): Promise<StaffContext | null> {
  const staff = await getStaffRole(user.id);
  return staff ? { user, role: staff.role, isLead: staff.isLead, freelance: staff.freelance } : null;
}

/** The signed-in active reviewer, or null for anyone else. For route handlers. */
export async function currentStaff(): Promise<StaffContext | null> {
  const user = await getCurrentUser();
  return user ? staffFor(user) : null;
}

/** For console pages: the signed-in reviewer, a sign-in redirect, or a generic not-found. */
export async function requireStaff(next: string): Promise<StaffContext> {
  const user = await requireUser(next);
  const staff = await staffFor(user);
  if (!staff) notFound();
  return staff;
}

/** For console actions and route handlers: throws AuthorizationError instead of redirecting. */
export async function authorizeStaff(opts: { lead?: boolean } = {}): Promise<StaffContext> {
  const user = await getCurrentUser();
  if (!user) throw new AuthorizationError("Your session has ended. Sign in again.");
  const staff = await staffFor(user);
  if (!staff) throw new AuthorizationError("You’re not on the active reviewer roster.");
  if (opts.lead && !staff.isLead) throw new AuthorizationError("Only a review lead can do this.");
  return staff;
}

/** Leads and partners run quality sampling. */
export function canSeeQuality(staff: StaffContext): boolean {
  return staff.isLead || staff.role === "partner";
}

/**
 * The SQL condition for the Premium orders a reviewer may open, optionally narrowed to some
 * states. Every console query on evaluation_orders goes through it.
 */
export function visibleOrders(staff: StaffContext, states: readonly (typeof CONSOLE_STATES)[number][] = CONSOLE_STATES): SQL {
  const base = and(eq(evaluationOrders.tier, "premium"), inArray(evaluationOrders.state, [...states]))!;
  if (staff.isLead || !staff.freelance) return base;
  const me = staff.user.id;
  const db = getDb();
  return and(
    base,
    or(
      exists(
        db
          .select({ one: sql`1` })
          .from(reviewGates)
          .where(and(eq(reviewGates.orderId, evaluationOrders.id), or(eq(reviewGates.assigneeId, me), eq(reviewGates.signedBy, me)))),
      ),
      exists(
        db
          .select({ one: sql`1` })
          .from(qualitySamples)
          .where(and(eq(qualitySamples.orderId, evaluationOrders.id), eq(qualitySamples.secondPartnerId, me))),
      ),
    ),
  )!;
}
