/**
 * The canonical form of a released Premium report, hashed when the founder shares it so the
 * verification page can show the shared copy was signed and not edited since. Pure: the
 * caller hashes the string (SHA-256) on the server.
 *
 * Canonical JSON: object keys sorted by code unit, no whitespace, Dates as ISO 8601 strings,
 * undefined object members left out (as JSON does). Non-finite numbers, bigints, functions
 * and symbols are rejected rather than silently changed.
 */
import { GATE_ORDER } from "@/lib/review/rules";
import type { GateId } from "@/lib/taxonomy";

export class NotCanonicalisable extends Error {
  constructor(path: string, reason: string) {
    super(`Can't canonicalise ${path || "the value"}: ${reason}`);
    this.name = "NotCanonicalisable";
  }
}

function encode(value: unknown, path: string): string {
  if (value === null) return "null";
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw new NotCanonicalisable(path, "invalid date");
    return JSON.stringify(value.toISOString());
  }
  switch (typeof value) {
    case "string":
    case "boolean":
      return JSON.stringify(value);
    case "number":
      if (!Number.isFinite(value)) throw new NotCanonicalisable(path, "non-finite number");
      return JSON.stringify(value);
    case "object": {
      if (Array.isArray(value)) {
        return `[${value.map((item, i) => (item === undefined ? "null" : encode(item, `${path}[${i}]`))).join(",")}]`;
      }
      const entries = Object.entries(value as Record<string, unknown>)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
      return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${encode(v, path ? `${path}.${k}` : k)}`).join(",")}}`;
    }
    default:
      throw new NotCanonicalisable(path, `${typeof value} values aren't JSON`);
  }
}

/** The value as canonical JSON: equal content always gives the same string. */
export function canonicalJson(value: unknown): string {
  return encode(value, "");
}

/** Part of the hashed content; bump it whenever the content below changes shape. */
export const REPORT_HASH_VERSION = 1;

export type ReportOverride = {
  id: string;
  dimension: string;
  subScore: string;
  fromScore: number;
  toScore: number;
  reason: string;
  gate: GateId;
  byUserId: string;
  createdAt: Date;
};

export type ReportGate = {
  gate: GateId;
  signedBy: string | null;
  signedAt: Date | null;
  recommendation: string | null;
  verdict: string | null;
};

/** Everything the released report shows, as stored: the evaluation, overrides and signatures. */
export type ReportContent = {
  orderId: string;
  releasedAt: Date;
  evaluation: {
    id: string;
    version: number;
    scorecard: unknown;
    claims: unknown;
    redFlags: unknown;
    questions: unknown;
    valuation: unknown;
  };
  overrides: readonly ReportOverride[];
  gates: readonly ReportGate[];
};

function byTimeThenId(a: ReportOverride, b: ReportOverride): number {
  return a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/**
 * The canonical string of a released report. Overrides are ordered by time (then id) and
 * gates by gate, so the order rows come back from the database in never matters.
 */
export function canonicalReport(content: ReportContent): string {
  const gates = [...content.gates].sort((a, b) => GATE_ORDER.indexOf(a.gate) - GATE_ORDER.indexOf(b.gate));
  const g5 = gates.find((g) => g.gate === "G5");
  return canonicalJson({
    v: REPORT_HASH_VERSION,
    orderId: content.orderId,
    releasedAt: content.releasedAt,
    evaluation: content.evaluation,
    overrides: [...content.overrides].sort(byTimeThenId),
    signatures: gates.map((g) => ({ gate: g.gate, signedBy: g.signedBy, signedAt: g.signedAt })),
    recommendation: { text: g5?.recommendation ?? null, verdict: g5?.verdict ?? null },
  });
}
