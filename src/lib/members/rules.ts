/**
 * Membership rules: roles, invites and seats. Pure, so it is safe for client and server and
 * covered by unit tests.
 */
import { z } from "zod";
import { sellsExtraSeats } from "@/lib/billing/catalog";
import { PLANS, type PlanId } from "@/lib/plans";

export const MEMBER_ROLES = ["owner", "member", "viewer"] as const;
export type Role = (typeof MEMBER_ROLES)[number];

export const ROLE_LABEL: Record<Role, string> = { owner: "Owner", member: "Member", viewer: "Viewer" };

export const ROLE_DESCRIPTION: Record<Role, string> = {
  owner: "Manages billing, members and workspace settings.",
  member: "Views and edits the workspace’s data.",
  viewer: "Views the workspace’s data without changing it.",
};

export const INVITE_TTL_DAYS = 7;

/** Invite tokens are random base64url strings (see newInviteToken). */
export const inviteTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{20,100}$/);

const DAY = 86_400_000;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function sameEmail(a: string, b: string): boolean {
  return normalizeEmail(a) === normalizeEmail(b);
}

export function inviteExpiresAt(now: Date): Date {
  return new Date(now.getTime() + INVITE_TTL_DAYS * DAY);
}

export type InviteState = "pending" | "expired" | "accepted";

export function inviteState(invite: { expiresAt: Date; acceptedAt: Date | null }, now: Date): InviteState {
  if (invite.acceptedAt) return "accepted";
  return invite.expiresAt > now ? "pending" : "expired";
}

export type InviteProblem = "accepted" | "expired" | "wrong_email";

/** Why the signed-in person can't accept this invite, or null when they can. */
export function inviteProblem(
  invite: { email: string; expiresAt: Date; acceptedAt: Date | null },
  userEmail: string,
  now: Date,
): InviteProblem | null {
  const state = inviteState(invite, now);
  if (state !== "pending") return state;
  return sameEmail(invite.email, userEmail) ? null : "wrong_email";
}

/** What to tell someone who opens an invite link they can't use. */
export const INVITE_PROBLEM_COPY: Record<InviteProblem | "not_found", { title: string; body: string }> = {
  not_found: {
    title: "This invite link doesn’t work",
    body: "It may have been revoked, or a newer link replaced it. Ask the person who invited you to send it again.",
  },
  expired: {
    title: "This invite has expired",
    body: `Invite links work for ${INVITE_TTL_DAYS} days. Ask the person who invited you to resend it.`,
  },
  accepted: {
    title: "This invite was already used",
    body: "Each invite link works once. If you accepted it, the workspace is in your list.",
  },
  wrong_email: {
    title: "This invite is for a different email",
    body: "Sign in with the address the invite was sent to, then open the link again.",
  },
};

/** Whether one more person fits. `seats` null means the plan has no seat limit. */
export function hasFreeSeat(seats: number | null, seatsInUse: number): boolean {
  return seats == null || seatsInUse < seats;
}

/** What to tell an owner whose workspace has no free seat. */
export function seatLimitMessage(plan: PlanId, seats: number): string {
  if (sellsExtraSeats(plan)) return `All ${seats} seats are in use. Add seats in Billing, or remove someone first.`;
  const included = `${seats} seat${seats === 1 ? "" : "s"}`;
  if (plan === "free") return `The Free plan includes ${included}. Choose a plan in Billing to invite your team.`;
  return `${PLANS[plan].name} includes ${included}. Choose a plan with more seats in Billing.`;
}

/**
 * Whether the workspace still has an owner after one member's role changes. `nextRole`
 * null means the member is removed or leaves.
 */
export function keepsAnOwner(ownerIds: readonly string[], userId: string, nextRole: Role | null): boolean {
  if (nextRole === "owner") return true;
  return ownerIds.some((id) => id !== userId);
}
