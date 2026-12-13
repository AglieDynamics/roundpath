/**
 * The round figures form as the founder types it (strings), and its conversion to
 * EvaluationInputs. Amounts accept "1.5m" or "250k"; percentages are typed as 0 to 100.
 * Field keys match the paths of evaluationInputsSchema, so server errors land on the
 * right field. Pure: safe for client and server.
 */
import { parseAmount } from "@/lib/format";
import { CURRENCIES, type Currency } from "@/lib/taxonomy";
import { NEUTRAL_QUALITATIVE_SCORE, QUALITATIVE_CHECKS, type InputStage, type OverlayId, type QualitativeCheck } from "./engine";
import { PLAN_YEARS, type EvaluationInputsDraft } from "./inputs";
import type { ExtractedFigures } from "./model-output";

export type FiguresDraft = {
  company: string;
  stage: InputStage;
  overlays: OverlayId[];
  currency: Currency;
  roundSize: string;
  preMoney: string;
  cash: string;
  revenue: string[];
  grossMargin: string[];
  opex: string[];
  arrYear1: string;
  arpa: string;
  churn: string;
  cac: string;
  peerMultiple: string;
  peerMultipleSource: string;
  qualitative: Record<QualitativeCheck, number>;
};

export function isCurrency(value: string): value is Currency {
  return (CURRENCIES as readonly string[]).includes(value);
}

/** What the workspace already knows: the company and its open round. */
export type EvaluationPrefill = { company: string; stage: InputStage; currency: Currency; roundSize: number | null };

export function initialDraft(prefill: EvaluationPrefill): FiguresDraft {
  const blank = () => Array.from({ length: PLAN_YEARS }, () => "");
  return {
    company: prefill.company,
    stage: prefill.stage,
    overlays: [],
    currency: prefill.currency,
    roundSize: prefill.roundSize === null ? "" : formatAmount(prefill.roundSize),
    preMoney: "",
    cash: "",
    revenue: blank(),
    grossMargin: blank(),
    opex: blank(),
    arrYear1: "",
    arpa: "",
    churn: "",
    cac: "",
    peerMultiple: "",
    peerMultipleSource: "",
    qualitative: Object.fromEntries(QUALITATIVE_CHECKS.map((k) => [k, NEUTRAL_QUALITATIVE_SCORE])) as Record<QualitativeCheck, number>,
  };
}

export function formatAmount(value: number): string {
  return value.toLocaleString("en-GB", { maximumFractionDigits: 2 });
}

function formatPercent(fraction: number): string {
  return String(Math.round(fraction * 10_000) / 100);
}

type Parsed = { value: number | null; error: string | null };

function amount(text: string): Parsed {
  if (text.trim() === "") return { value: null, error: null };
  const value = parseAmount(text);
  return value === null ? { value: null, error: "Enter a number, like 1,500,000 or 1.5m" } : { value, error: null };
}

function percentage(text: string): Parsed {
  const trimmed = text.trim().replace(/%$/, "").trim();
  if (trimmed === "") return { value: null, error: null };
  const value = Number(trimmed.replace(",", "."));
  if (!Number.isFinite(value) || value < 0 || value > 100) return { value: null, error: "Enter a percentage from 0 to 100" };
  return { value: value / 100, error: null };
}

function plainNumber(text: string): Parsed {
  const trimmed = text.trim().replace(/[x×]$/i, "").trim();
  if (trimmed === "") return { value: null, error: null };
  const value = Number(trimmed.replace(",", "."));
  return Number.isFinite(value) ? { value, error: null } : { value: null, error: "Enter a number, like 4.5" };
}

/**
 * Converts the draft into EvaluationInputs. Text that isn't a number becomes a field error
 * here; ranges and required fields are checked by evaluationInputsSchema on the server.
 */
export function draftToInputs(draft: FiguresDraft): { inputs: EvaluationInputsDraft; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const take = (path: string, parsed: Parsed) => {
    if (parsed.error) errors[path] = parsed.error;
    return parsed.value;
  };
  const row = (key: "revenue" | "opex" | "grossMargin", parse: (t: string) => Parsed) =>
    Array.from({ length: PLAN_YEARS }, (_, i) => take(`plan.${key}.${i}`, parse(draft[key][i] ?? "")));

  return {
    inputs: {
      company: draft.company,
      stage: draft.stage,
      overlays: draft.overlays,
      currency: draft.currency,
      roundSize: take("roundSize", amount(draft.roundSize)),
      preMoney: take("preMoney", amount(draft.preMoney)),
      cash: take("cash", amount(draft.cash)),
      plan: { revenue: row("revenue", amount), grossMargin: row("grossMargin", percentage), opex: row("opex", amount) },
      arrYear1: take("arrYear1", amount(draft.arrYear1)),
      unit: {
        arpa: take("unit.arpa", amount(draft.arpa)),
        churn: take("unit.churn", percentage(draft.churn)),
        cac: take("unit.cac", amount(draft.cac)),
      },
      peerMultiple: take("peerMultiple", plainNumber(draft.peerMultiple)),
      peerMultipleSource: draft.peerMultipleSource,
      qualitative: draft.qualitative,
    },
    errors,
  };
}

/**
 * Puts figures read from the material into the empty fields of the draft; what the founder
 * already typed stays. Returns the schema paths that were filled, to highlight for checking.
 */
export function applyExtractedFigures(draft: FiguresDraft, figures: ExtractedFigures): { draft: FiguresDraft; filled: string[] } {
  const next: FiguresDraft = { ...draft, revenue: [...draft.revenue], grossMargin: [...draft.grossMargin], opex: [...draft.opex] };
  const filled: string[] = [];
  const fill = (path: string, current: string, value: number | null, format: (n: number) => string, set: (text: string) => void) => {
    if (current.trim() !== "" || value === null) return;
    set(format(value));
    filled.push(path);
  };

  fill("roundSize", draft.roundSize, figures.roundSize, formatAmount, (t) => (next.roundSize = t));
  fill("preMoney", draft.preMoney, figures.preMoney, formatAmount, (t) => (next.preMoney = t));
  fill("cash", draft.cash, figures.cash, formatAmount, (t) => (next.cash = t));
  for (let i = 0; i < PLAN_YEARS; i++) {
    fill(`plan.revenue.${i}`, draft.revenue[i] ?? "", figures.plan.revenue[i] ?? null, formatAmount, (t) => (next.revenue[i] = t));
    fill(`plan.grossMargin.${i}`, draft.grossMargin[i] ?? "", figures.plan.grossMargin[i] ?? null, formatPercent, (t) => (next.grossMargin[i] = t));
    fill(`plan.opex.${i}`, draft.opex[i] ?? "", figures.plan.opex[i] ?? null, formatAmount, (t) => (next.opex[i] = t));
  }
  fill("arrYear1", draft.arrYear1, figures.arrYear1, formatAmount, (t) => (next.arrYear1 = t));
  fill("unit.arpa", draft.arpa, figures.unit.arpa, formatAmount, (t) => (next.arpa = t));
  fill("unit.churn", draft.churn, figures.unit.churn, formatPercent, (t) => (next.churn = t));
  fill("unit.cac", draft.cac, figures.unit.cac, formatAmount, (t) => (next.cac = t));
  if (draft.peerMultiple.trim() === "" && figures.peerMultiple !== null && figures.peerMultipleSource !== null) {
    next.peerMultiple = String(figures.peerMultiple);
    next.peerMultipleSource = figures.peerMultipleSource;
    filled.push("peerMultiple", "peerMultipleSource");
  }
  if (draft.overlays.length === 0 && figures.overlays.length > 0) {
    next.overlays = figures.overlays;
    filled.push("overlays");
  }
  return { draft: next, filled };
}
