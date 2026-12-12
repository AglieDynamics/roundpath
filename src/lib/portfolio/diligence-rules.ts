/**
 * Diligence checklist rules: the default items, who may unsign, ordering and progress.
 * Pure, so the signing rules are unit-tested; the actions live beside the deal page.
 */
import { z } from "zod";
import type { MemberRole } from "@/lib/session";

/** The checklist every new deal starts with, in order. */
export const DEFAULT_DILIGENCE_ITEMS = [
  "Deck reviewed",
  "Founder call",
  "Market check",
  "Financial model",
  "Customer references",
  "Cap table and legal",
  "IC memo",
] as const;

export const DILIGENCE_LABEL_MAX = 120;
export const DILIGENCE_NOTE_MAX = 1000;
export const MAX_DILIGENCE_ITEMS = 50;

export const diligenceLabelSchema = z
  .string()
  .trim()
  .min(1, "Name the item, e.g. Customer references")
  .max(DILIGENCE_LABEL_MAX, `Keep it under ${DILIGENCE_LABEL_MAX} characters`);

export const diligenceNoteSchema = z
  .string()
  .trim()
  .max(DILIGENCE_NOTE_MAX, `Keep it under ${DILIGENCE_NOTE_MAX} characters`)
  .transform((v) => (v === "" ? null : v));

export type SignState = { signedBy: string | null; signedAt: Date | null };

export function isSigned(item: SignState): boolean {
  return item.signedAt !== null;
}

/**
 * Only the person who signed an item, or a workspace owner, can take the signature back.
 * Items signed by someone who has since left can be unsigned by an owner.
 */
export function canUnsign(item: SignState, userId: string, role: MemberRole): boolean {
  return isSigned(item) && (role === "owner" || item.signedBy === userId);
}

export type MoveDirection = "up" | "down";

/** The list with one item moved a place up or down; null when it can't move that way. */
export function moveItem<T extends { id: string }>(items: readonly T[], id: string, direction: MoveDirection): T[] | null {
  const from = items.findIndex((item) => item.id === id);
  const to = direction === "up" ? from - 1 : from + 1;
  if (from === -1 || to < 0 || to >= items.length) return null;
  const next = [...items];
  [next[from], next[to]] = [next[to]!, next[from]!];
  return next;
}

export function diligenceProgress(items: readonly SignState[]): { signed: number; total: number } {
  return { signed: items.filter(isSigned).length, total: items.length };
}
