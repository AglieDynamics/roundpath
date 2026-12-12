/**
 * Deal pipeline rules: stages, sources, form parsing and what a stage move changes. Pure,
 * so the rules are unit-tested; the database side lives in deals.ts.
 */
import { z } from "zod";
import { optionalAmount, optionalDay, optionalText, optionalWebsite, requiredText } from "@/lib/raise/input";
import { COMPANY_STAGES, CURRENCIES, DEAL_STAGES, SECTORS, type Currency, type DealStage, type Sector } from "@/lib/taxonomy";

export function isDealStage(value: string): value is DealStage {
  return (DEAL_STAGES as readonly string[]).includes(value);
}

export function isSector(value: string): value is Sector {
  return (SECTORS as readonly string[]).includes(value);
}

export function isCurrency(value: string): value is Currency {
  return (CURRENCIES as readonly string[]).includes(value);
}

/** Closed and Passed end a deal; every other stage is still open. */
export function isOpenStage(stage: DealStage): boolean {
  return stage !== "closed" && stage !== "passed";
}

/** Mirrors the `deal_source` enum in the schema. */
export const DEAL_SOURCES = [
  "roundpath_intro",
  "pitch_form",
  "api",
  "sourcing",
  "warm_intro",
  "event",
  "outbound",
  "manual",
] as const;
export type DealSource = (typeof DEAL_SOURCES)[number];

export const DEAL_SOURCE_LABEL: Record<DealSource, string> = {
  roundpath_intro: "RoundPath intro",
  pitch_form: "Pitch form",
  api: "API",
  sourcing: "Sourcing",
  warm_intro: "Warm intro",
  event: "Event",
  outbound: "Outbound",
  manual: "Added by hand",
};

/** Sources a person can pick when adding a deal; the others are set by RoundPath itself. */
export const MANUAL_DEAL_SOURCES = ["manual", "warm_intro", "event", "outbound"] as const satisfies readonly DealSource[];

/** Up to three sectors per company, as on listings and Match. */
export const MAX_DEAL_SECTORS = 3;
export const PASS_REASON_MAX = 300;
export const DEAL_NOTES_MAX = 5000;
export const DEAL_DOCUMENT_LABEL_MAX = 80;

const unique = (values: readonly string[]) => new Set(values).size === values.length;

const sectorList = z
  .array(z.enum(SECTORS, "Pick sectors from the list"))
  .max(MAX_DEAL_SECTORS, `Pick up to ${MAX_DEAL_SECTORS} sectors`)
  .refine(unique, "Pick each sector once");

const optionalCompanyStage = z
  .literal("")
  .transform(() => null)
  .or(z.enum(COMPANY_STAGES, "Pick a stage"));

/** A member's user id, or "" for nobody. The action checks the id belongs to the workspace. */
const optionalOwner = z
  .string()
  .trim()
  .max(64)
  .transform((v) => (v === "" ? null : v));

const dealFields = {
  companyName: requiredText(120, "Add the company name"),
  website: optionalWebsite,
  companyStage: optionalCompanyStage,
  sectors: sectorList,
  country: optionalText(80),
  roundSize: optionalAmount,
  currency: z.enum(CURRENCIES, "Pick a currency"),
  ownerId: optionalOwner,
  nextStep: optionalText(200),
  dueDate: optionalDay,
  notes: optionalText(DEAL_NOTES_MAX),
};

/** A deal added by hand from the pipeline. */
export const newDealSchema = z.object({ ...dealFields, source: z.enum(MANUAL_DEAL_SOURCES, "Pick where the deal came from") });

/** The deal page's details form. The pass reason only shows while the deal is Passed. */
export const dealDetailsSchema = z.object({ ...dealFields, passReason: optionalText(PASS_REASON_MAX) });

/** Form fields as the server reads them: every value once, sectors as a list. */
export function dealFormInput(formData: FormData): Record<string, unknown> {
  return { ...Object.fromEntries(formData), sectors: formData.getAll("sectors") };
}

/** Host name without "www.", e.g. "acme.com", for duplicate checks. Null for anything unparseable. */
export function domainFromWebsite(website: string | null): string | null {
  if (!website || !URL.canParse(website)) return null;
  return new URL(website).hostname.replace(/^www\./, "").toLowerCase() || null;
}

export const passReasonSchema = z
  .string()
  .trim()
  .min(2, "Add a short reason, e.g. Too early for us")
  .max(PASS_REASON_MAX, `Keep it under ${PASS_REASON_MAX} characters`);

/** A move to Passed asks why; a deal already in Passed keeps its reason. */
export function needsPassReason(from: DealStage, to: DealStage): boolean {
  return to === "passed" && from !== "passed";
}

export type DealStageUpdate = {
  stage: DealStage;
  stageChangedAt: Date;
  passedAt: Date | null;
  /** Only set when the deal moves to Passed; leaving Passed keeps the old reason on record. */
  passReason?: string;
};

export type DealMovePlan =
  | { kind: "unchanged" }
  | { kind: "needs_reason" }
  | { kind: "move"; update: DealStageUpdate };

/**
 * What a move from `from` to `to` writes. Passed records when and why; leaving Passed
 * clears the date but keeps the reason, so the learning record isn't lost.
 */
export function planDealMove(from: DealStage, to: DealStage, passReason: string | null, now: Date): DealMovePlan {
  if (from === to) return { kind: "unchanged" };
  if (to === "passed") {
    if (!passReason) return { kind: "needs_reason" };
    return { kind: "move", update: { stage: to, stageChangedAt: now, passedAt: now, passReason } };
  }
  return { kind: "move", update: { stage: to, stageChangedAt: now, passedAt: null } };
}
