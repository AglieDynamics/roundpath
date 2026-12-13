/**
 * The round figures the engine runs on (EvaluationInputs): validation, defaults and the
 * mapping from company stages. Pure: safe for client and server. Units are documented in
 * engine.ts.
 */
import { z } from "zod";
import type { EvaluationInputs } from "@/db/schema/evaluation";
import { CURRENCIES, type CompanyStage, type Currency } from "@/lib/taxonomy";
import { INPUT_STAGES, NEUTRAL_QUALITATIVE_SCORE, OVERLAY_IDS, QUALITATIVE_CHECKS, type InputStage } from "./engine";
import type { ExtractedFigures } from "./model-output";

export const PLAN_YEARS = 5;
export const COMPANY_MAX = 200;
export const SOURCE_MAX = 300;
/** Above this a multiple is a misread or a typo, not a market multiple. */
export const MAX_PEER_MULTIPLE = 100;

/** Series C and later are weighted as growth. */
export function inputStageFor(stage: CompanyStage): InputStage {
  return stage === "series_c_plus" ? "growth" : stage;
}

const amount = z.number("Enter a number");
const positive = amount.positive("Enter an amount above zero").nullable();
const nonNegative = amount.min(0, "Enter zero or more").nullable();
const fraction = amount.min(0, "Use 0 to 100%").max(1, "Use 0 to 100%").nullable();
const planRow = (item: z.ZodType<number | null>) => z.array(item).length(PLAN_YEARS);

export const evaluationInputsSchema = z
  .object({
    company: z.string().trim().min(1, "Add the company name").max(COMPANY_MAX, `Keep it under ${COMPANY_MAX} characters`),
    stage: z.enum(INPUT_STAGES, "Pick a stage"),
    overlays: z.array(z.enum(OVERLAY_IDS)).transform((list) => [...new Set(list)]),
    currency: z.enum(CURRENCIES, "Pick a currency"),
    roundSize: positive,
    preMoney: positive,
    cash: nonNegative,
    plan: z.object({ revenue: planRow(nonNegative), grossMargin: planRow(fraction), opex: planRow(nonNegative) }),
    arrYear1: nonNegative,
    unit: z.object({ arpa: positive, churn: fraction, cac: positive }),
    peerMultiple: amount.positive("Enter a multiple above zero").max(MAX_PEER_MULTIPLE, `Enter a multiple up to ${MAX_PEER_MULTIPLE}×`).nullable(),
    peerMultipleSource: z
      .string()
      .trim()
      .max(SOURCE_MAX, `Keep it under ${SOURCE_MAX} characters`)
      .transform((v) => (v === "" ? null : v))
      .nullable(),
    qualitative: z.record(z.enum(QUALITATIVE_CHECKS), z.int().min(1).max(5)),
  })
  .refine((v) => v.peerMultiple === null || v.peerMultipleSource !== null, {
    path: ["peerMultipleSource"],
    message: "Say where the multiple comes from and when. Without a source there is no valuation.",
  });

/** The inputs as submitted, before the schema's checks and clean-up. */
export type EvaluationInputsDraft = z.input<typeof evaluationInputsSchema>;

export function neutralQualitative(): EvaluationInputs["qualitative"] {
  return Object.fromEntries(QUALITATIVE_CHECKS.map((k) => [k, NEUTRAL_QUALITATIVE_SCORE]));
}

/** Inputs with only what is known about the company: every figure blank, checks neutral. */
export function blankInputs(base: { company: string; stage: InputStage; currency: Currency; roundSize: number | null }): EvaluationInputs {
  const empty = () => Array.from({ length: PLAN_YEARS }, () => null);
  return {
    company: base.company,
    stage: base.stage,
    overlays: [],
    currency: base.currency,
    roundSize: base.roundSize,
    preMoney: null,
    cash: null,
    plan: { revenue: empty(), grossMargin: empty(), opex: empty() },
    arrYear1: null,
    unit: { arpa: null, churn: null, cac: null },
    peerMultiple: null,
    peerMultipleSource: null,
    qualitative: neutralQualitative(),
  };
}

/** Fills the blanks of `inputs` with figures read from the material. Known values win. */
export function withExtractedFigures(inputs: EvaluationInputs, figures: ExtractedFigures): EvaluationInputs {
  const pick = <T,>(known: T | null, found: T | null) => known ?? found;
  const years = (known: (number | null)[], found: (number | null)[]) =>
    Array.from({ length: PLAN_YEARS }, (_, i) => pick(known[i] ?? null, found[i] ?? null));
  const multipleKnown = inputs.peerMultiple !== null && inputs.peerMultipleSource !== null;
  return {
    ...inputs,
    overlays: inputs.overlays.length > 0 ? inputs.overlays : figures.overlays,
    roundSize: pick(inputs.roundSize, figures.roundSize),
    preMoney: pick(inputs.preMoney, figures.preMoney),
    cash: pick(inputs.cash, figures.cash),
    plan: {
      revenue: years(inputs.plan.revenue, figures.plan.revenue),
      grossMargin: years(inputs.plan.grossMargin, figures.plan.grossMargin),
      opex: years(inputs.plan.opex, figures.plan.opex),
    },
    arrYear1: pick(inputs.arrYear1, figures.arrYear1),
    unit: {
      arpa: pick(inputs.unit.arpa, figures.unit.arpa),
      churn: pick(inputs.unit.churn, figures.unit.churn),
      cac: pick(inputs.unit.cac, figures.unit.cac),
    },
    peerMultiple: multipleKnown ? inputs.peerMultiple : figures.peerMultiple,
    peerMultipleSource: multipleKnown ? inputs.peerMultipleSource : figures.peerMultipleSource,
  };
}
