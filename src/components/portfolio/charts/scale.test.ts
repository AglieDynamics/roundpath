import { describe, expect, it } from "vitest";
import { formatTick, formatValue, labelIndexes, niceTicks } from "./scale";

describe("niceTicks", () => {
  it("covers the range with round steps from zero", () => {
    expect(niceTicks(0, 2.37)).toEqual([0, 1, 2, 3]);
    expect(niceTicks(0, 87_000)).toEqual([0, 25_000, 50_000, 75_000, 100_000]);
  });

  it("spans negative values", () => {
    expect(niceTicks(-0.12, 0.31)).toEqual([-0.2, 0, 0.2, 0.4]);
  });

  it("gives a flat series room", () => {
    expect(niceTicks(1, 1)).toEqual([0, 0.5, 1, 1.5]);
    expect(niceTicks(0, 0)).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(niceTicks(-2, -2)).toEqual([-3, -2, -1, 0]);
  });
});

describe("labelIndexes", () => {
  it("keeps the first and last label and thins the middle", () => {
    expect(labelIndexes(12, 600, 72)).toEqual([0, 2, 4, 6, 8, 11]);
    expect(labelIndexes(3, 600, 72)).toEqual([0, 1, 2]);
    expect(labelIndexes(1, 600, 72)).toEqual([0]);
    expect(labelIndexes(0, 600, 72)).toEqual([]);
  });

  it("never prints labels on top of each other on a narrow chart", () => {
    const idx = labelIndexes(24, 280, 72);
    expect(idx[0]).toBe(0);
    expect(idx[idx.length - 1]).toBe(23);
    expect(idx.length).toBeLessThanOrEqual(4);
  });
});

describe("formats", () => {
  it("formats values and ticks per kind", () => {
    expect(formatValue(1_500_000, { kind: "money", currency: "EUR" })).toBe("€1.5M");
    expect(formatValue(2.345, { kind: "multiple" })).toBe("2.35×");
    expect(formatValue(0.153, { kind: "ratio" })).toBe("15.3%");
    expect(formatValue(8.26, { kind: "months" })).toBe("8.3 mo");
    expect(formatValue(null, { kind: "count" })).toBe("–");
    expect(formatTick(0.2, { kind: "ratio" })).toBe("20%");
    expect(formatTick(1.5, { kind: "multiple" })).toBe("1.5×");
    expect(formatTick(2, { kind: "multiple" })).toBe("2×");
    expect(formatTick(0.25, { kind: "multiple" })).toBe("0.25×");
    expect(formatTick(0.75, { kind: "multiple" })).toBe("0.75×");
  });
});
