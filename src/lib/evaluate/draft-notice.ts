/**
 * What the email tells the person who ordered an evaluation when its AI draft fails. Snapshot
 * and Pro orders are tried again from the order page; Premium orders, reviews investors
 * request included, are restarted by the RoundPath review team, which reads replies to the
 * email. Pure: safe for tests.
 */
import type { EvaluationTier } from "./tiers";

export type OrderNotice = { subject: string; lines: string[] };

export function draftFailedNotice(order: { tier: EvaluationTier; companyName: string }, reason: string): OrderNotice {
  const next = order.tier === "premium" ? ["Reply to this email and we’ll restart it with the same files.", "", "Open the order:"] : ["Open the order to try again:"];
  return { subject: `We couldn’t finish your evaluation of ${order.companyName}`, lines: [reason, "", ...next] };
}
