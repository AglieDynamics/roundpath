/**
 * Zod schemas for the holdings forms: vehicles, companies, positions, marks, conversions,
 * exits and the fund ledger. Form fields arrive as strings; empty optional fields become null.
 * Schemas that check "not in the future" take today's date, so they stay pure and testable.
 * Ids are only checked for shape here: the actions verify each one belongs to the workspace.
 */
import { z } from "zod";
import { parseAmount } from "@/lib/format";
import { optionalEmail, optionalText, optionalWebsite, requiredText } from "@/lib/raise/input";
import { COMPANY_STAGES, CURRENCIES, SECTORS } from "@/lib/taxonomy";
import { LEDGER_KINDS } from "./cash-flows-rules";
import { AMOUNT_MAX, FX_RATE_MAX } from "./fx";
import { isIsoDate } from "./metrics-calendar";
import { INSTRUMENTS, MANUAL_MARK_METHODS, VEHICLE_KINDS } from "./positions-rules";

const NUMBER_HINT = "Enter a number, like 250000 or 1.5m";
const TOO_LARGE = "That number is too large";

/** "1,500,000", "1.5m", "250k" and "20%" all parse; anything else becomes NaN and fails. */
function toNumber(value: string): number {
  return parseAmount(value.replace(/%$/, "")) ?? Number.NaN;
}

type NumberRule = { min?: number; minMessage?: string; positive?: boolean; max?: number; maxMessage?: string; integer?: boolean };

function numberRule(rule: NumberRule) {
  let n = z.number(NUMBER_HINT).max(rule.max ?? AMOUNT_MAX, rule.maxMessage ?? TOO_LARGE);
  if (rule.positive) n = n.positive(rule.minMessage ?? "Enter more than zero");
  else n = n.min(rule.min ?? 0, rule.minMessage ?? "Enter zero or more");
  if (rule.integer) n = n.int("Enter a whole number");
  return n;
}

export function requiredNumber(missing: string, rule: NumberRule = {}) {
  return z.string().trim().min(1, missing).transform(toNumber).pipe(numberRule(rule));
}

export function optionalNumber(rule: NumberRule = {}) {
  return z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : toNumber(v)))
    .pipe(numberRule(rule).nullable());
}

const percentRule = { max: 100, maxMessage: "Enter a percentage up to 100" };
const fxRule = { positive: true, max: FX_RATE_MAX, maxMessage: "That rate looks wrong" };

export const optionalPercent = optionalNumber(percentRule);
export const optionalFxRate = optionalNumber(fxRule);

const DATE_HINT = "Pick a date";

export function requiredPastDay(today: string, missing = DATE_HINT) {
  return z
    .string()
    .trim()
    .min(1, missing)
    .refine(isIsoDate, DATE_HINT)
    .refine((d) => d <= today, "Pick a date on or before today");
}

export function optionalPastDay(today: string) {
  return z
    .string()
    .trim()
    .refine((d) => d === "" || isIsoDate(d), DATE_HINT)
    .refine((d) => d === "" || d <= today, "Pick a date on or before today")
    .transform((d) => (d === "" ? null : d));
}

export const optionalDay = z
  .string()
  .trim()
  .refine((d) => d === "" || isIsoDate(d), DATE_HINT)
  .transform((d) => (d === "" ? null : d));

/** A choice from a select: any string comes in, only a listed code goes out. */
function choice<const T extends readonly [string, ...string[]]>(values: T, message: string) {
  return z.string().pipe(z.enum(values, message));
}

export const currencySchema = choice(CURRENCIES, "Pick a currency");

// ---------- vehicles ----------

export const vehicleInputSchema = z.object({
  name: requiredText(120, "Name the vehicle"),
  kind: choice(VEHICLE_KINDS, "Pick a kind"),
  currency: currencySchema,
  vintage: optionalNumber({
    min: 1980,
    minMessage: "Use a year such as 2026",
    max: 2100,
    maxMessage: "Use a year such as 2026",
    integer: true,
  }),
  targetSize: optionalNumber({ positive: true }),
  managementFeePct: optionalNumber({ max: 10, maxMessage: "Management fees are usually under 10%" }),
  carryPct: optionalNumber({ max: 50, maxMessage: "Carry is usually under 50%" }),
  hurdlePct: optionalNumber({ max: 50, maxMessage: "Hurdles are usually under 50%" }),
});
export type VehicleInput = z.infer<typeof vehicleInputSchema>;

// ---------- companies ----------

const sectorSchema = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : v))
  .pipe(z.enum(SECTORS, "Pick a sector").nullable());

const stageSchema = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : v))
  .pipe(z.enum(COMPANY_STAGES, "Pick a stage").nullable());

export const companyInputSchema = z.object({
  name: requiredText(120, "Name the company"),
  website: optionalWebsite,
  sector: sectorSchema,
  stage: stageSchema,
  country: optionalText(80),
  founderEmail: optionalEmail,
});
export type CompanyInput = z.infer<typeof companyInputSchema>;

// ---------- positions ----------

export function positionInputSchema(today: string) {
  return z.object({
    vehicleId: z.uuid("Pick a vehicle"),
    companyId: z.uuid("Pick a company"),
    instrument: choice(INSTRUMENTS, "Pick an instrument"),
    currency: currencySchema,
    investedOn: requiredPastDay(today, "Add the date you invested"),
    cost: requiredNumber("Enter the amount invested", { positive: true }),
    fxRate: optionalFxRate,
    fxDate: optionalPastDay(today),
    ownershipPct: optionalPercent,
    shares: optionalNumber(),
    valuationCap: optionalNumber({ positive: true }),
    discountPct: optionalNumber({ max: 99, maxMessage: "Enter a discount under 100%" }),
    interestPct: optionalNumber({ max: 100, maxMessage: "Enter a rate up to 100%" }),
    maturityOn: optionalDay,
    notes: optionalText(2000),
  });
}
export type PositionInput = z.infer<ReturnType<typeof positionInputSchema>>;

export function markInputSchema(today: string) {
  return z.object({
    positionId: z.uuid(),
    markedOn: requiredPastDay(today),
    value: requiredNumber("Enter the value"),
    method: choice(MANUAL_MARK_METHODS, "Pick how you valued it"),
    fxRate: optionalFxRate,
    fxDate: optionalPastDay(today),
    note: optionalText(500),
  });
}
export type MarkInput = z.infer<ReturnType<typeof markInputSchema>>;

export function conversionInputSchema(today: string) {
  return z.object({
    positionId: z.uuid(),
    convertedOn: requiredPastDay(today, "Add the date the round closed"),
    preMoneyValuation: requiredNumber("Enter the pre-money valuation", { positive: true }),
    newMoney: requiredNumber("Enter the new money raised"),
    price: z.discriminatedUnion("basis", [
      z.object({ basis: z.literal("price"), pricePerShare: requiredNumber("Enter the price per share", { positive: true }) }),
      z.object({ basis: z.literal("shares"), preMoneyShares: requiredNumber("Enter the pre-money shares", { positive: true }) }),
    ]),
    fxRate: optionalFxRate,
    fxDate: optionalPastDay(today),
    note: optionalText(500),
  });
}
export type ConversionInput = z.infer<ReturnType<typeof conversionInputSchema>>;

export function exitInputSchema(today: string) {
  return z.object({
    positionId: z.uuid(),
    exitedOn: requiredPastDay(today, "Add the exit date"),
    proceeds: requiredNumber("Enter the proceeds, or 0"),
    note: optionalText(500),
  });
}

export function writeOffInputSchema(today: string) {
  return z.object({
    positionId: z.uuid(),
    writtenOffOn: requiredPastDay(today, "Add the date"),
    note: optionalText(500),
  });
}

// ---------- ledger ----------

const optionalId = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : v))
  .pipe(z.uuid("Pick a position").nullable());

export function cashFlowInputSchema(today: string) {
  return z.object({
    vehicleId: z.uuid("Pick a vehicle"),
    kind: choice(LEDGER_KINDS, "Pick a kind"),
    flowDate: requiredPastDay(today),
    amount: requiredNumber("Enter the amount", { positive: true }),
    positionId: optionalId,
    note: optionalText(500),
  });
}
export type CashFlowInput = z.infer<ReturnType<typeof cashFlowInputSchema>>;

/** FX is required across currencies; within one currency the rate is 1 and the date is dropped. */
export function fxFields(
  needed: boolean,
  input: { fxRate: number | null; fxDate: string | null },
): { ok: true; fxRate: number; fxDate: string | null } | { ok: false; fieldErrors: Record<string, string> } {
  if (!needed) return { ok: true, fxRate: 1, fxDate: null };
  const fieldErrors: Record<string, string> = {};
  if (input.fxRate == null) fieldErrors.fxRate = "Enter the rate into the vehicle currency";
  if (input.fxDate == null) fieldErrors.fxDate = "Add the date of the rate";
  if (input.fxRate == null || input.fxDate == null) return { ok: false, fieldErrors };
  return { ok: true, fxRate: input.fxRate, fxDate: input.fxDate };
}
