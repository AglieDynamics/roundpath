/**
 * Labels and small state rules for LPs, their calls and distributions, portal invites,
 * report sends and co-invest offers. Pure: safe for client, server and tests.
 */
import type { CashFlowStatus } from "@/lib/portfolio/cash-flows-rules";
import { committedBy, type LpFlowKind } from "./capital-account";
import type { ReportFigures } from "./template";

export const LP_KINDS = ["individual", "institution", "family_office", "fund_of_funds"] as const;
export type LpKind = (typeof LP_KINDS)[number];
export const LP_KIND_LABEL: Record<LpKind, string> = {
  individual: "Individual",
  institution: "Institution",
  family_office: "Family office",
  fund_of_funds: "Fund of funds",
};

export const LP_FLOW_LABEL: Record<LpFlowKind, string> = {
  capital_call: "Capital call",
  distribution: "Distribution",
};

/** What a flow's status means for each kind: a call is outstanding then received; a distribution declared then paid. */
export function lpFlowStatusLabel(kind: LpFlowKind, status: CashFlowStatus): string {
  if (status === "settled") return kind === "capital_call" ? "Received" : "Paid";
  return kind === "capital_call" ? "Outstanding" : "Declared";
}

/** The verb for settling a pending flow. */
export const SETTLE_LABEL: Record<LpFlowKind, string> = { capital_call: "Mark received", distribution: "Mark paid" };

/** Said wherever calls, distributions or co-invest appear. */
export const MONEY_NOTE =
  "RoundPath records calls and distributions and sends the notices. It never holds or moves money: payments go between you and your LPs directly.";
/** The same, addressed to an LP in the portal. */
export const MONEY_NOTE_FOR_LPS =
  "RoundPath records capital calls and distributions and sends the notices. It never holds or moves money: payments go between you and the fund manager directly, so confirm any bank details with them.";
export const COINVEST_NOTE =
  "Soft commitments are indications of interest, not subscriptions. RoundPath does not form funds or SPVs, run KYC or move money: any investment is completed with the manager and their partners.";

// ---------- portal invites ----------

export const INVITE_TTL_DAYS = 14;
const DAY_MS = 86_400_000;

/** Portal invite tokens are 32 URL-safe characters (24 random bytes). */
export const INVITE_TOKEN_BYTES = 24;
export function isInviteToken(value: string): boolean {
  return /^[A-Za-z0-9_-]{32}$/.test(value);
}

export type PortalState = "active" | "invited" | "expired" | "none";

export function inviteExpiresAt(invitedAt: Date): Date {
  return new Date(invitedAt.getTime() + INVITE_TTL_DAYS * DAY_MS);
}

/** Where an LP's portal access stands. */
export function portalState(
  lp: { userId: string | null; inviteTokenHash: string | null; invitedAt: Date | null },
  now: Date,
): PortalState {
  if (lp.userId) return "active";
  if (!lp.inviteTokenHash || !lp.invitedAt) return "none";
  return inviteExpiresAt(lp.invitedAt) > now ? "invited" : "expired";
}

export const PORTAL_STATE_LABEL: Record<PortalState, string> = {
  active: "Portal access",
  invited: "Invited",
  expired: "Invite expired",
  none: "Not invited",
};

// ---------- report sends ----------

export const SEND_STATUSES = ["queued", "sent", "failed"] as const;
export type SendStatus = (typeof SEND_STATUSES)[number];
export const SEND_STATUS_LABEL: Record<SendStatus, string> = { queued: "Queued", sent: "Sent", failed: "Failed" };

export function isSendStatus(value: string): value is SendStatus {
  return (SEND_STATUSES as readonly string[]).includes(value);
}

/**
 * Who a quarterly letter goes to: the LPs committed to its vehicle by the date its figures
 * were taken (`as_of`), since an LP who committed later wasn't part of that quarter. A letter
 * without that date goes to every LP committed to the vehicle.
 */
export function letterRecipients<T extends { vehicleId: string; committedOn: string }>(
  letter: { vehicleId: string; figures: ReportFigures },
  commitments: readonly T[],
): T[] {
  const forVehicle = commitments.filter((c) => c.vehicleId === letter.vehicleId);
  const asOf = letter.figures.as_of;
  return typeof asOf === "string" ? committedBy(forVehicle, asOf) : forVehicle;
}

// ---------- co-invest ----------

/** Invitee link slugs are 22 URL-safe characters (16 random bytes). */
export function isOfferSlug(value: string): boolean {
  return /^[A-Za-z0-9_-]{22}$/.test(value);
}

export type OfferState = "open" | "past_deadline" | "closed";

/** An offer takes responses until it is closed, and not after its deadline day. */
export function offerState(offer: { closedAt: Date | null; deadline: string | null }, today: string): OfferState {
  if (offer.closedAt) return "closed";
  if (offer.deadline && offer.deadline < today) return "past_deadline";
  return "open";
}

export const OFFER_STATE_LABEL: Record<OfferState, string> = { open: "Open", past_deadline: "Past deadline", closed: "Closed" };

export type InviteeResponse = "committed" | "declined" | "viewed" | "not_opened";

export function inviteeResponse(invitee: { respondedAt: Date | null; declined: boolean; viewedAt: Date | null }): InviteeResponse {
  if (invitee.respondedAt) return invitee.declined ? "declined" : "committed";
  return invitee.viewedAt ? "viewed" : "not_opened";
}

export const INVITEE_RESPONSE_LABEL: Record<InviteeResponse, string> = {
  committed: "Soft-committed",
  declined: "Declined",
  viewed: "Viewed",
  not_opened: "Not opened",
};

export type PortalInviteProblem = "expired" | "wrong_email";

/** Why a signed-in person can't accept a portal invite, or null when they can. Emails compare case-insensitively. */
export function portalInviteProblem(invite: { email: string; invitedAt: Date }, userEmail: string, now: Date): PortalInviteProblem | null {
  if (inviteExpiresAt(invite.invitedAt) <= now) return "expired";
  return invite.email.trim().toLowerCase() === userEmail.trim().toLowerCase() ? null : "wrong_email";
}

/** What to tell someone who opens a portal invite link they can't use. */
export const PORTAL_INVITE_COPY: Record<PortalInviteProblem | "not_found", { title: string; body: string }> = {
  not_found: {
    title: "This invite link doesn’t work",
    body: "It may have been used already, replaced by a newer link or revoked. Ask the fund that invited you to send a new one.",
  },
  expired: {
    title: "This invite has expired",
    body: `Portal invites work for ${INVITE_TTL_DAYS} days. Ask the fund that invited you to send a new one.`,
  },
  wrong_email: {
    title: "This invite is for another email address",
    body: "Sign in with the email address the invite was sent to.",
  },
};
