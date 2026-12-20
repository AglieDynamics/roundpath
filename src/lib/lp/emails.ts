import "server-only";
import type { Tx } from "@/db";
import { randomToken, sha256Hex } from "@/lib/crypto";
import { env } from "@/lib/env";
import { date, moneyExact } from "@/lib/format";
import { absoluteUrl } from "@/lib/http";
import { enqueueJob } from "@/lib/jobs/queue";
import type { LpFlowKind } from "./capital-account";
import { INVITE_TOKEN_BYTES, INVITE_TTL_DAYS } from "./rules";

/**
 * Links and emails to LPs and co-investors: portal invites, call and distribution notices
 * and co-invest invitations. Every email is queued as `email.send`.
 */

export function portalUrl(): string {
  return absoluteUrl("/lp", env.APP_URL);
}

export function portalInviteUrl(token: string): string {
  return absoluteUrl(`/lp/invite/${token}`, env.APP_URL);
}

export function offerUrl(slug: string): string {
  return absoluteUrl(`/c/${slug}`, env.APP_URL);
}

/** A fresh portal invite token; only its SHA-256 is stored. */
export function newInviteToken(): { token: string; hash: string } {
  const token = randomToken(INVITE_TOKEN_BYTES);
  return { token, hash: sha256Hex(token) };
}

export function inviteInstructions(email: string): string {
  return `Sign in, or create a RoundPath account, with this email address (${email}). The link works once, for ${INVITE_TTL_DAYS} days.`;
}

export async function sendPortalInvite(input: { email: string; lpName: string; managerName: string; senderName: string; token: string }): Promise<void> {
  const text = [
    `${input.senderName} at ${input.managerName} invited ${input.lpName} to their LP portal on RoundPath.`,
    "",
    "In the portal you see your own capital account, your statements and letters, and the capital calls and distributions addressed to you. Nothing else from the fund is shared.",
    "",
    "Open your invitation:",
    portalInviteUrl(input.token),
    "",
    inviteInstructions(input.email),
  ].join("\n");
  await enqueueJob("email.send", { to: input.email, subject: `${input.managerName} invited you to their LP portal`, text });
}

export type NoticeInput = {
  kind: LpFlowKind;
  email: string;
  lpName: string;
  managerName: string;
  vehicleName: string;
  currency: string;
  amount: number;
  flowDate: string;
  dueDate: string | null;
  note: string | null;
  /** The LP has portal access, so the email can point there. */
  portal: boolean;
};

const PAYMENT_WARNING =
  "RoundPath records capital calls and distributions and sends these notices; it never holds or moves money. Payment details come from the manager directly: confirm any bank details with them before you send money.";

export function noticeEmail(input: NoticeInput): { subject: string; text: string } {
  const call = input.kind === "capital_call";
  const amount = moneyExact(input.amount, input.currency);
  const lines = [
    `Dear ${input.lpName},`,
    "",
    call
      ? `${input.managerName} has issued a capital call for ${input.vehicleName}.`
      : `${input.managerName} has declared a distribution from ${input.vehicleName}.`,
    "",
    `Amount: ${amount}`,
    `Notice date: ${date(input.flowDate)}`,
    input.dueDate ? `${call ? "Due by" : "Payment date"}: ${date(input.dueDate)}` : null,
    input.note ? `Note: ${input.note}` : null,
    "",
    PAYMENT_WARNING,
    input.portal ? "" : null,
    input.portal ? `Your capital account is in the LP portal: ${portalUrl()}` : null,
  ];
  return {
    subject: `${call ? "Capital call" : "Distribution"} notice: ${input.vehicleName}`,
    text: lines.filter((line) => line !== null).join("\n"),
  };
}

/** Queues a call or distribution notice; pass the transaction that records the flow to queue it with the flow. */
export async function sendFlowNotice(input: NoticeInput, tx?: Tx): Promise<void> {
  const { subject, text } = noticeEmail(input);
  await enqueueJob("email.send", { to: input.email, subject, text }, { tx });
}

export async function sendOfferInvite(input: {
  email: string;
  name: string;
  managerName: string;
  title: string;
  deadline: string | null;
  slug: string;
}): Promise<void> {
  const text = [
    `Dear ${input.name},`,
    "",
    `${input.managerName} is sharing a co-investment opportunity with you: ${input.title}.`,
    input.deadline ? `They’re collecting soft commitments until ${date(input.deadline)}.` : null,
    "",
    "Read the summary and tell them how much you’d like to invest, or decline:",
    offerUrl(input.slug),
    "",
    "This link is personal to you; no account is needed. A soft commitment is an indication of interest, not a subscription. RoundPath does not form funds or SPVs, run KYC or move money.",
  ]
    .filter((line) => line !== null)
    .join("\n");
  await enqueueJob("email.send", { to: input.email, subject: `Co-invest opportunity from ${input.managerName}: ${input.title}`, text });
}
