import { describe, expect, it } from "vitest";
import { canonicalJson, canonicalReport, NotCanonicalisable, type ReportContent } from "./report-hash";

describe("canonicalJson", () => {
  it("sorts object keys at every depth and drops whitespace", () => {
    expect(canonicalJson({ b: 1, a: { d: [3, { z: true, y: null }], c: "x" } })).toBe('{"a":{"c":"x","d":[3,{"y":null,"z":true}]},"b":1}');
  });

  it("gives the same string whatever order keys were inserted in", () => {
    expect(canonicalJson({ x: 1, y: 2 })).toBe(canonicalJson({ y: 2, x: 1 }));
  });

  it("writes dates as ISO strings and leaves out undefined members, as JSON does", () => {
    expect(canonicalJson({ at: new Date("2026-12-01T10:00:00Z"), gone: undefined })).toBe('{"at":"2026-12-01T10:00:00.000Z"}');
    expect(canonicalJson([1, undefined])).toBe("[1,null]");
  });

  it("escapes strings exactly like JSON", () => {
    expect(canonicalJson({ q: 'He said "€1.5M"\n' })).toBe(JSON.stringify({ q: 'He said "€1.5M"\n' }));
  });

  it("rejects values JSON can't carry instead of changing them", () => {
    expect(() => canonicalJson({ n: Number.NaN })).toThrow(NotCanonicalisable);
    expect(() => canonicalJson({ n: Infinity })).toThrow(/n: non-finite number/);
    expect(() => canonicalJson({ b: BigInt(1) })).toThrow(NotCanonicalisable);
    expect(() => canonicalJson({ d: new Date("not a date") })).toThrow(/invalid date/);
  });
});

const content = (): ReportContent => ({
  orderId: "o-1",
  releasedAt: new Date("2026-12-10T09:00:00Z"),
  evaluation: {
    id: "e-1",
    version: 1,
    scorecard: { version: 1, tier: "premium" },
    claims: [{ id: "C1", claim: "Revenue is EUR 985k.", page: 11 }],
    redFlags: [],
    questions: [],
    valuation: null,
  },
  overrides: [
    { id: "ov-b", dimension: "D2", subScore: "2.1", fromScore: 2, toScore: 3, reason: "Contracts seen in the data room.", gate: "G2", byUserId: "u-ana", createdAt: new Date("2026-12-05T10:00:00Z") },
    { id: "ov-a", dimension: "D3", subScore: "3.2", fromScore: 4, toScore: 3, reason: "Churn is higher in the cohort data.", gate: "G3", byUserId: "u-fin", createdAt: new Date("2026-12-04T10:00:00Z") },
  ],
  gates: [
    { gate: "G6", signedBy: "u-par", signedAt: new Date("2026-12-10T09:00:00Z"), recommendation: null, verdict: null },
    { gate: "G5", signedBy: "u-par", signedAt: new Date("2026-12-09T09:00:00Z"), recommendation: "Proceed once the data consent programme is live.", verdict: "conditional" },
    { gate: "G1", signedBy: "u-ana", signedAt: new Date("2026-12-02T09:00:00Z"), recommendation: null, verdict: null },
  ],
});

describe("canonicalReport", () => {
  it("doesn't depend on the order rows come back in", () => {
    const shuffled = content();
    shuffled.overrides = [...shuffled.overrides].reverse();
    shuffled.gates = [...shuffled.gates].reverse();
    expect(canonicalReport(shuffled)).toBe(canonicalReport(content()));
  });

  it("orders signatures by gate and carries the partner's recommendation and verdict", () => {
    const parsed = JSON.parse(canonicalReport(content())) as {
      v: number;
      signatures: { gate: string }[];
      overrides: { id: string }[];
      recommendation: { text: string; verdict: string };
    };
    expect(parsed.v).toBe(1);
    expect(parsed.signatures.map((s) => s.gate)).toEqual(["G1", "G5", "G6"]);
    expect(parsed.overrides.map((o) => o.id)).toEqual(["ov-a", "ov-b"]);
    expect(parsed.recommendation).toEqual({ text: "Proceed once the data consent programme is live.", verdict: "conditional" });
  });

  it("changes when anything the report shows changes", () => {
    const base = canonicalReport(content());
    const edited = content();
    edited.overrides = [{ ...edited.overrides[0]!, reason: "Edited after release." }, edited.overrides[1]!];
    const newVersion = content();
    newVersion.evaluation = { ...newVersion.evaluation, version: 2 };
    const resigned = content();
    resigned.gates = [{ ...resigned.gates[0]!, signedAt: new Date("2026-12-11T09:00:00Z") }, ...resigned.gates.slice(1)];
    for (const changed of [edited, newVersion, resigned]) expect(canonicalReport(changed)).not.toBe(base);
  });
});
