/** Outreach entry kinds and labels, matching the outreach_kind enum. Safe for client and server. */
import type { outreachKind } from "@/db/schema/enums";

export type OutreachKind = (typeof outreachKind.enumValues)[number];

export const OUTREACH_KIND_LABEL: Record<OutreachKind, string> = {
  email: "Email",
  call: "Call",
  meeting: "Meeting",
  intro: "Intro",
  deck_sent: "Deck sent",
  follow_up: "Follow-up",
  note: "Note",
};

export const OUTREACH_KINDS = Object.keys(OUTREACH_KIND_LABEL) as [OutreachKind, ...OutreachKind[]];

export const OUTREACH_DIRECTIONS = ["outbound", "inbound"] as const;
export type OutreachDirection = (typeof OUTREACH_DIRECTIONS)[number];
