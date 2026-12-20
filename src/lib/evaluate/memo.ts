/**
 * The IC memo, composed from the engine result and the cited claims; Claude writes none of
 * it, so every number in it is the engine's and every citation is the API's. Snapshot
 * gets a short memo (grade and top gaps). Pure: safe for client and server.
 */
import type { CitedClaim } from "@/db/schema/evaluation";
import { integer, money, multiple, percent } from "@/lib/format";
import { COMPANY_STAGE_LABEL } from "@/lib/taxonomy";
import { citationLabel, isUnreadEntry } from "./claims";
import {
  CONFIDENCE_LABEL,
  DIMENSION_IDS,
  DIMENSIONS,
  KILL_SWITCH_IDS,
  KILL_SWITCH_OUTCOME_LABEL,
  KILL_SWITCHES,
  RECOMMENDATION_LABEL,
  topGaps,
  type DimensionId,
  type EngineResult,
  type Gap,
  type Runway,
} from "./engine";
import type { ClaimToVerify, DiligenceQuestion, RedFlag } from "./model-output";
import { EVALUATION_DISCLAIMER, TIER_LABEL, type EvaluationTier } from "./tiers";

export type MemoInput = {
  tier: EvaluationTier;
  company: string;
  currency: string;
  result: EngineResult;
  claims: readonly CitedClaim[];
  redFlags: readonly RedFlag[];
  claimsToVerify: readonly ClaimToVerify[];
  questions: readonly DiligenceQuestion[];
  unstable: readonly DimensionId[];
  /** Whether the founder entered the figures or Claude read them from the material. */
  inputsOrigin: "founder" | "material";
  /** Reviewer score overrides applied on top of the AI draft. */
  overridesApplied: number;
  /** A Premium report whose six review gates are signed and released. */
  signed?: boolean;
};

export type MemoSection = { heading: string; lines: string[] };
export type MemoDocument = { title: string; subtitle: string; sections: MemoSection[]; disclaimer: string };

export function reviewLabel(tier: EvaluationTier, signed = false): string {
  if (tier !== "premium") return "AI only, not reviewed by a person";
  return signed ? "Checked and signed by named reviewers through six gates" : "AI draft for human review";
}

export function runwayText(runway: Runway): string {
  return runway.funded ? "funded through the plan" : `${runway.months.toFixed(1)} months`;
}

function citations(ids: readonly string[], claimsById: ReadonlyMap<string, CitedClaim>): string {
  const labels = [...new Set(ids.map((id) => claimsById.get(id)).filter((c) => c !== undefined).map(citationLabel))];
  return labels.length > 0 ? ` (${labels.join("; ")})` : "";
}

export function gapLine(gap: Gap, claimsById: ReadonlyMap<string, CitedClaim>): string {
  if (gap.kind === "kill_switch") {
    return `${gap.id} ${gap.label}: ${KILL_SWITCH_OUTCOME_LABEL[gap.result].toLowerCase()}. ${gap.evidence}${citations(gap.claimIds, claimsById)}`;
  }
  return `${gap.criterionId} ${gap.criterionName} (${DIMENSIONS[gap.dimension].name}): ${gap.evidence}${citations(gap.claimIds, claimsById)}`;
}

function summaryLines(result: EngineResult): string[] {
  const a = result.aggregate;
  const penalty =
    a.lowConfidenceCount > 0
      ? `, less ${integer(a.lowConfidenceCount * 5)} for ${integer(a.lowConfidenceCount)} low-confidence dimension${a.lowConfidenceCount === 1 ? "" : "s"}`
      : "";
  return [
    `Grade ${a.grade} · ${RECOMMENDATION_LABEL[a.recommendation]} · ${integer(a.adjusted)} out of 100 (weighted ${integer(a.weighted)}${penalty}).`,
    ...a.notes,
  ];
}

function metricLines(result: EngineResult, currency: string): string[] {
  const { metrics: m, bearCase: b } = result;
  const lines: string[] = [];
  if (m.runway) lines.push(`Runway after the round: ${runwayText(m.runway)}; lowest cash ${money(m.cashTrough, currency)}.`);
  if (m.burnMultiple !== null) lines.push(`Burn multiple, Year 1: ${multiple(m.burnMultiple)}.`);
  if (m.paybackMonths !== null) lines.push(`CAC payback: ${m.paybackMonths.toFixed(1)} months.`);
  if (m.ltvToCac !== null) lines.push(`LTV:CAC on gross margin: ${m.ltvToCac.toFixed(1)}:1.`);
  if (b) {
    const breakeven = (year: number | null) => (year === null ? "none in the plan" : `Year ${year}`);
    lines.push(
      `Bear case (revenue 30% below plan, costs unchanged): runway ${runwayText(b.runway)}, lowest cash ${money(b.cashTrough, currency)}, breakeven ${breakeven(b.breakevenYearBase)} on plan and ${breakeven(b.breakevenYearBear)} in the bear case${b.fragile ? ". Fragile: under 9 months of runway" : ""}.`,
    );
  }
  return lines.length > 0 ? lines : ["No plan figures were given, so runway and the bear case were not calculated."];
}

function valuationLines(result: EngineResult, currency: string): string[] {
  const v = result.valuation;
  if (!v) {
    return [
      result.valuationMissing === "no_plan"
        ? "No valuation: it needs the five-year plan."
        : "No valuation: add a peer EV/revenue multiple and its source. The engine never guesses market multiples.",
    ];
  }
  return [
    `Indicative pre-money ${money(v.low, currency)} to ${money(v.high, currency)}, midpoint ${money(v.mid, currency)}.`,
    `Peer multiple ${multiple(v.peerMultiple)} less a ${percent(v.discount, { ratio: true, digits: 0 })} private-company discount, on Year 2 revenue: ${money(v.peerMethod, currency)}.`,
    `Venture capital method at a ${rate(v.hurdleRate)} target return, two dilutive rounds: ${money(v.vcMethod, currency)}.`,
    `DCF at the same rate: ${money(v.dcf, currency)}${v.terminalValueShare !== null && v.terminalValueShare > 0.85 ? " (terminal value over 85%)" : ""}.`,
    ...(v.spread !== null && v.spread > 0.5 ? ["The methods spread more than half the midpoint, so treat the range as low confidence."] : []),
    ...(v.askVsMid !== null ? [`The ask is ${v.askVsMid >= 0 ? "+" : ""}${percent(v.askVsMid, { ratio: true, digits: 0 })} against the midpoint.`] : []),
    `Multiple source: ${v.source}.`,
  ];
}

/** 50%, 27.5%: whole percentages without a decimal. */
export function rate(value: number): string {
  return percent(value, { ratio: true, digits: Number.isInteger(Math.round(value * 1000) / 10) ? 0 : 1 });
}

export function composeMemo(input: MemoInput): MemoDocument {
  const { result, currency } = input;
  const claimsById = new Map(input.claims.map((c) => [c.id, c]));
  const stage = COMPANY_STAGE_LABEL[result.stage];
  const title = `IC memo: ${input.company}`;
  const subtitle = `${stage} · ${TIER_LABEL[input.tier]} · ${reviewLabel(input.tier, input.signed)}`;
  const unread = input.claims.filter(isUnreadEntry).map((c) => `${c.fileName}: ${c.claim.replace(/^Not read: /, "")}`);
  const unreadSection: MemoSection[] = unread.length > 0 ? [{ heading: "Material not read", lines: unread }] : [];

  if (input.tier === "snapshot") {
    return {
      title,
      subtitle,
      sections: [
        { heading: "Summary", lines: summaryLines(result) },
        { heading: "Top gaps", lines: topGaps(result).map((g) => gapLine(g, claimsById)) },
        ...unreadSection,
      ],
      disclaimer: EVALUATION_DISCLAIMER,
    };
  }

  const sections: MemoSection[] = [{ heading: "Summary", lines: summaryLines(result) }];
  if (input.overridesApplied > 0) {
    sections[0]!.lines.push(`Includes ${integer(input.overridesApplied)} reviewer score change${input.overridesApplied === 1 ? "" : "s"}.`);
  }
  sections.push({
    heading: "Scores",
    lines: DIMENSION_IDS.map((d) => {
      const r = result.aggregate.dimensions[d];
      const unstable = input.unstable.includes(d) ? ", unstable across two runs" : "";
      return `${d} ${r.name}: ${integer(r.score)} · weight ${percent(r.weight, { ratio: true, digits: 0 })} · ${CONFIDENCE_LABEL[r.confidence].toLowerCase()} confidence${unstable}`;
    }),
  });
  if (input.redFlags.length > 0) {
    sections.push({ heading: "Red flags", lines: input.redFlags.map((f) => `${f.text}${citations(f.claimIds, claimsById)}`) });
  }
  const openSwitches = KILL_SWITCH_IDS.filter((k) => result.killSwitches[k].result === "fail" || result.killSwitches[k].result === "untested");
  if (openSwitches.length > 0) {
    sections.push({
      heading: "Kill-switches not passed",
      lines: openSwitches.map((k) => {
        const s = result.killSwitches[k];
        return `${k} ${KILL_SWITCHES[k].label}: ${KILL_SWITCH_OUTCOME_LABEL[s.result].toLowerCase()}. ${s.evidence}${citations(s.claimIds, claimsById)}`;
      }),
    });
  }
  sections.push({ heading: "Recomputed metrics and bear case", lines: metricLines(result, currency) });
  sections.push({ heading: "Indicative valuation", lines: valuationLines(result, currency) });
  const toVerify = input.claimsToVerify
    .map((c) => ({ claim: claimsById.get(c.claimId), reason: c.reason }))
    .filter((c): c is { claim: CitedClaim; reason: string } => c.claim !== undefined);
  if (toVerify.length > 0) {
    sections.push({
      heading: "Claims to verify",
      lines: toVerify.map(({ claim, reason }) => `${claim.claim} (${citationLabel(claim)}): ${reason}`),
    });
  }
  if (input.questions.length > 0) {
    sections.push({ heading: "Diligence questions", lines: input.questions.map((q) => `${q.priority} [${q.dimension}] ${q.question}`) });
  }
  sections.push(...unreadSection);
  if (input.inputsOrigin === "material") {
    sections.push({
      heading: "Figures",
      lines: ["The round and plan figures were read from the material by Claude, each from a cited passage, and were not confirmed by the founder."],
    });
  }
  return { title, subtitle, sections, disclaimer: EVALUATION_DISCLAIMER };
}

/** The memo as plain text, for copying. */
export function memoText(memo: MemoDocument): string {
  const body = memo.sections.map((s) => [s.heading.toUpperCase(), ...s.lines.map((l) => `- ${l}`)].join("\n"));
  return [memo.title, memo.subtitle, "", ...body.flatMap((b) => [b, ""]), memo.disclaimer].join("\n");
}
