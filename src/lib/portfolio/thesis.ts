/**
 * The investor's thesis: stages, sectors, countries, round and cheque ranges, and the weekly
 * digest switch. It ranks Sourcing; without one there is no score. Pure; safe for client and server.
 */
import { z } from "zod";
import { money } from "@/lib/format";
import { optionalAmount } from "@/lib/raise/input";
import { COMPANY_STAGE_LABEL, COMPANY_STAGES, CURRENCIES, SECTORS, type CompanyStage } from "@/lib/taxonomy";
import { isCurrency, isSector } from "./deals-rules";

export type Thesis = {
  stages: CompanyStage[];
  sectors: string[];
  countries: string[];
  currency: string;
  roundMin: number | null;
  roundMax: number | null;
  chequeMin: number | null;
  chequeMax: number | null;
  weeklyDigest: boolean;
};

export const MAX_THESIS_COUNTRIES = 120;

/** A thesis ranks listings once it says something about stage, sector, place or round size. */
export function hasThesisCriteria(thesis: Thesis | null): thesis is Thesis {
  return (
    thesis !== null &&
    (thesis.stages.length > 0 ||
      thesis.sectors.length > 0 ||
      thesis.countries.length > 0 ||
      thesis.roundMin !== null ||
      thesis.roundMax !== null)
  );
}

const unique = (values: readonly string[]) => new Set(values).size === values.length;

const rangeOk = (min: number | null, max: number | null) => min === null || max === null || min <= max;

/** The thesis form's input. Amounts arrive as typed ("1.5m"); countries are checked against the directory by the action. */
export const thesisInputSchema = z
  .object({
    stages: z.array(z.enum(COMPANY_STAGES)).refine(unique),
    sectors: z.array(z.enum(SECTORS)).refine(unique),
    countries: z
      .array(z.string().trim().min(1).max(80))
      .max(MAX_THESIS_COUNTRIES, `Pick up to ${MAX_THESIS_COUNTRIES} countries`)
      .refine(unique, "Pick each country once"),
    currency: z.enum(CURRENCIES, "Pick a currency"),
    roundMin: optionalAmount,
    roundMax: optionalAmount,
    chequeMin: optionalAmount,
    chequeMax: optionalAmount,
    weeklyDigest: z.boolean(),
  })
  .refine((t) => rangeOk(t.roundMin, t.roundMax), { path: ["roundMax"], message: "Make the largest round at least the smallest" })
  .refine((t) => rangeOk(t.chequeMin, t.chequeMax), { path: ["chequeMax"], message: "Make the largest cheque at least the smallest" })
  .refine((t) => hasThesisCriteria(t), {
    path: ["stages"],
    message: "Pick at least one stage, sector or country, or set a round size",
  });

export type ThesisInput = z.input<typeof thesisInputSchema>;

const amountText = (value: number | null) => (value === null ? "" : String(value));

/** The thesis form's starting values: the saved thesis, or an empty one with the digest on. */
export function thesisFormValues(thesis: Thesis | null): ThesisInput {
  return {
    stages: thesis?.stages ?? [],
    sectors: (thesis?.sectors ?? []).filter(isSector),
    countries: thesis?.countries ?? [],
    currency: thesis && isCurrency(thesis.currency) ? thesis.currency : "EUR",
    roundMin: amountText(thesis?.roundMin ?? null),
    roundMax: amountText(thesis?.roundMax ?? null),
    chequeMin: amountText(thesis?.chequeMin ?? null),
    chequeMax: amountText(thesis?.chequeMax ?? null),
    weeklyDigest: thesis?.weeklyDigest ?? true,
  };
}

/** A range as "€1M to €5M", "from €1M", "up to €5M", or null when open on both ends. */
export function rangeLabel(min: number | null, max: number | null, currency: string): string | null {
  if (min !== null && max !== null) return `${money(min, currency)} to ${money(max, currency)}`;
  if (min !== null) return `from ${money(min, currency)}`;
  if (max !== null) return `up to ${money(max, currency)}`;
  return null;
}

const listOf = (items: readonly string[], shown: number) =>
  items.length > shown ? `${items.slice(0, shown).join(", ")} and ${items.length - shown} more` : items.join(", ");

/** Short lines describing a thesis, for previews and the digest email. */
export function summariseThesis(thesis: Thesis): { label: string; value: string }[] {
  const round = rangeLabel(thesis.roundMin, thesis.roundMax, thesis.currency);
  const cheque = rangeLabel(thesis.chequeMin, thesis.chequeMax, thesis.currency);
  return [
    { label: "Stages", value: thesis.stages.length > 0 ? thesis.stages.map((s) => COMPANY_STAGE_LABEL[s]).join(", ") : "Any stage" },
    { label: "Sectors", value: thesis.sectors.length > 0 ? listOf(thesis.sectors, 4) : "Any sector" },
    { label: "Countries", value: thesis.countries.length > 0 ? listOf(thesis.countries, 4) : "Anywhere" },
    { label: "Round size", value: round ?? "Any size" },
    ...(cheque ? [{ label: "Cheque", value: cheque }] : []),
  ];
}
